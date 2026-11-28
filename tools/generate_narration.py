#!/usr/bin/env python3
"""
YouTube CineGlow Pro — Studio Audio Narration & Soundtrack Mix Generator
Generates natural studio voiceover narration across all 6 showcase scenes via
the Gemini API CLI (`gemini-api tts`, model `gemini-3.8-flash-tts`) and mixes it
with dynamic ducked background music for the 1080p demo video.

Developer & Lead Architect: Giri Manohar Vemula
LinkedIn: https://www.linkedin.com/in/manoharv511
GitHub: https://github.com/ManoharVit
"""

import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import wave

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
BGM_WAV = os.path.join(BASE_DIR, 'soundtrack.wav')
OUTPUT_WAV = os.path.join(BASE_DIR, 'soundtrack_with_narration.wav')
CACHE_DIR = os.path.join(BASE_DIR, '.narration_cache')

TTS_MODEL = os.environ.get('GEMINI_TTS_MODEL') or 'gemini-3.8-flash-tts'
VOICE_NAME = os.environ.get('GEMINI_TTS_VOICE') or 'Achird'
TTS_LANGUAGE = 'en-US'
TTS_STYLE = (
    'Natural, steady studio narrator speaking clearly at a calm, even pace.'
)
# Gemini Free Tier allows 3 RPM on gemini-3.8-flash-tts; spacing requests prevents 429s.
TTS_PACE_SEC = float(os.environ.get('GEMINI_TTS_PACE_SEC', '21'))
BGM_DUCK_GAIN = 0.18
VOICE_GAIN = 1.15
OUTPUT_SAMPLE_RATE = '48000'
OUTPUT_CHANNELS = '2'

# Calibrated 96s narration (~30-35 words per 16.0s scene, <= 15.0s spoken)
SCENE_SCRIPTS = [
    (
        'scene_1',
        'CineGlow samples colors along the edges of your YouTube video and projects ScreenX lighting around all four sides of the player. It softens dark watch-page contrast in Chrome with no external hardware needed.',
        450    # Delay: 0.45s into Scene 1 (0.0s - 16.0s)
    ),
    (
        'scene_2',
        'Open the live-tinted popup to switch ScreenX on or off across four tabs. Pick a preset or dial intensity, spread, smoothness, and active edges in real time.',
        16400  # Delay: 16.4s into Scene 2 (16.0s - 32.0s)
    ),
    (
        'scene_3',
        'Built-in Web Audio processing clears up uneven mixes right in Chrome. Volume Normalization starts enabled by default, paired with a five-band equalizer from sixty hertz to twelve kilohertz and a safe three hundred percent boost.',
        32400  # Delay: 32.4s into Scene 3 (32.0s - 48.0s)
    ),
    (
        'scene_4',
        'Crop black bars and center video in Clean Theater Mode, then dial playback speed up to ten times, record live MKV clips, fill ultrawide displays, and save raw 4K PNG frames from the toolbar.',
        48400  # Delay: 48.4s into Scene 4 (48.0s - 64.0s)
    ),
    (
        'scene_5',
        'SponsorBlock skips sponsor segments on the timeline with one-click undo. Bracket keys mark and loop sections from A to B, while the Stats HUD tracks resolution, codecs, bitrate, and dropped frames live.',
        64400  # Delay: 64.4s into Scene 5 (64.0s - 80.0s)
    ),
    (
        'scene_6',
        'Built for Chrome Manifest V3 with strict permissions and four hundred ninety-three automated tests. Add CineGlow Pro for YouTube by Giri Manohar Vemula from the Chrome Web Store today.',
        80400  # Delay: 80.4s into Scene 6 (80.0s - 96.0s)
    ),
]


def resolve_binary(preferred_path: str | None, fallback_name: str) -> str:
    """Return runnable preferred_path or locate fallback_name on PATH."""
    if (
        preferred_path
        and os.path.isfile(preferred_path)
        and os.access(preferred_path, os.X_OK)
    ):
        return preferred_path
    resolved = shutil.which(fallback_name)
    if not resolved:
        raise FileNotFoundError(
            f"Required executable '{fallback_name}' not found "
            f"(checked '{preferred_path}' and PATH)"
        )
    return resolved


def generate_voiceover(tmp_dir: str, dry_run: bool = False) -> None:
    """Synthesize per-scene TTS narration WAV clips into tmp_dir via gemini-api tts."""
    if not SCENE_SCRIPTS:
        raise ValueError("SCENE_SCRIPTS must not be empty")
    os.makedirs(tmp_dir, exist_ok=True)
    print(f"Generating studio voiceover narration with gemini-api ({TTS_MODEL}, voice={VOICE_NAME})...")

    preferred_cli = os.environ.get('GEMINI_API_BIN') or os.path.expanduser('~/.local/bin/gemini-api')
    gemini_cli = resolve_binary(preferred_cli, 'gemini-api')

    for idx, (name, text, _delay_ms) in enumerate(SCENE_SCRIPTS):
        cache_key = hashlib.sha256(
            f"{TTS_MODEL}|{VOICE_NAME}|{TTS_LANGUAGE}|{TTS_STYLE}|{text}".encode('utf-8')
        ).hexdigest()[:16]
        cached_wav = os.path.join(CACHE_DIR, f"{name}_{cache_key}.wav")
        out_wav = os.path.join(tmp_dir, f"{name}.wav")
        if not dry_run and os.path.isfile(cached_wav):
            shutil.copyfile(cached_wav, out_wav)
            print(f"  -> Using cached {name} ({os.path.basename(cached_wav)})")
            continue

        if not dry_run and idx > 0 and TTS_PACE_SEC > 0:
            print(f"  -> Waiting {TTS_PACE_SEC:.0f}s for API rate limit before {name}...")
            time.sleep(TTS_PACE_SEC)
        cmd = [
            gemini_cli, 'tts', text,
            '--model', TTS_MODEL,
            '--voice', VOICE_NAME,
            '--language', TTS_LANGUAGE,
            '--style', TTS_STYLE,
            '--out', out_wav,
        ]
        if dry_run:
            cmd.append('--dry-run')
        print(f"  -> Synthesizing {name}...")
        for attempt in range(1, 4):
            proc = subprocess.run(cmd, capture_output=dry_run is False, text=True)
            if proc.returncode == 0:
                if proc.stdout:
                    print(proc.stdout.strip())
                if not dry_run and os.path.isfile(out_wav):
                    os.makedirs(CACHE_DIR, exist_ok=True)
                    shutil.copyfile(out_wav, cached_wav)
                break
            combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
            is_rate_limit = 'rate_limit_error' in combined or '429' in combined or 'too_many_requests' in combined
            is_daily_limit = 'per day' in combined.lower() or bool(re.search(r'retry in \d+h', combined, re.IGNORECASE))
            if is_rate_limit and not is_daily_limit and attempt < 3:
                match = re.search(r'retry in (\d+)s', combined, re.IGNORECASE)
                wait_s = (int(match.group(1)) + 3) if match else 30
                print(f"  -> Rate limited on {name}; retrying in {wait_s}s (attempt {attempt}/3)...")
                time.sleep(wait_s)
                continue
            if combined.strip():
                print(combined.strip(), file=sys.stderr)
            raise RuntimeError(
                f"gemini-api tts failed for '{name}' with exit code {proc.returncode}"
            )

    print("All scene voiceover clips synthesized successfully.")


def mix_soundtrack(tmp_dir: str) -> None:
    """Mix synthesized narration clips with BGM_WAV into OUTPUT_WAV via ffmpeg."""
    if not SCENE_SCRIPTS:
        raise ValueError("SCENE_SCRIPTS must not be empty")
    if not os.path.isfile(BGM_WAV):
        raise FileNotFoundError(f"Background soundtrack not found: {BGM_WAV}")
    preferred_ffmpeg = os.environ.get('FFMPEG_PATH') or '/opt/homebrew/bin/ffmpeg'
    ffmpeg_bin = resolve_binary(preferred_ffmpeg, 'ffmpeg')

    print(f"Mixing narration with background music: {BGM_WAV}...")

    inputs = ['-i', BGM_WAV]
    filter_parts = [f'[0:a]volume={BGM_DUCK_GAIN}[bgm_ducked];']
    voice_labels: list[str] = []

    for idx, (name, _, delay_ms) in enumerate(SCENE_SCRIPTS, start=1):
        clip_path = os.path.join(tmp_dir, f"{name}.wav")
        if not os.path.isfile(clip_path):
            raise FileNotFoundError(f"Synthesized voice clip not found: {clip_path}")
        with wave.open(clip_path, 'rb') as wf:
            dur_s = wf.getnframes() / float(wf.getframerate() or 1)
        print(f"  -> {name}: {dur_s:.2f}s (starts @{delay_ms / 1000:.2f}s)")
        inputs.extend(['-i', clip_path])
        filter_parts.append(
            f'[{idx}:a]adelay={delay_ms}|{delay_ms},volume={VOICE_GAIN},'
            f'aformat=sample_rates={OUTPUT_SAMPLE_RATE}:channel_layouts=stereo[v{idx}];'
        )
        voice_labels.append(f'[v{idx}]')

    filter_parts.append(
        f"{''.join(voice_labels)}amix=inputs={len(SCENE_SCRIPTS)}:normalize=0[voice];"
    )
    filter_parts.append('[bgm_ducked][voice]amix=inputs=2:normalize=0[out]')

    cmd = [
        ffmpeg_bin, '-y',
        *inputs,
        '-filter_complex', ''.join(filter_parts),
        '-map', '[out]',
        '-ar', OUTPUT_SAMPLE_RATE,
        '-ac', OUTPUT_CHANNELS,
        OUTPUT_WAV,
    ]

    try:
        subprocess.run(cmd, check=True)
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(
            f"ffmpeg mix failed with exit code {exc.returncode}"
        ) from exc
    print(f"Master soundtrack with narration generated at: {OUTPUT_WAV}")


if __name__ == '__main__':
    dry_run = '--dry-run' in sys.argv[1:]
    with tempfile.TemporaryDirectory(prefix='cineglow_narration_') as tmp_dir:
        generate_voiceover(tmp_dir, dry_run=dry_run)
        if not dry_run:
            mix_soundtrack(tmp_dir)
