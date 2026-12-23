(() => {
  'use strict';

  const SPEED_BUTTON_CLASS = 'cineglow-speed-button';
  const SPEED_ICON_PATH = 'M12 4a8 8 0 0 0-8 8c0 2.2.9 4.2 2.3 5.7l1.4-1.4A6 6 0 0 1 6 12a6 6 0 1 1 12 0c0 1.6-.6 3-1.7 4.3l1.4 1.4A8 8 0 0 0 12 4zm-1 4v4.6l2.8 1.7.8-1.3-2.1-1.3V8h-1.5z';
  const PRESET_SPEEDS = [0.25, 0.5, 1.0, 1.5, 2.0, 5.0];
  const SYNC_THROTTLE_MS = 550;

  const lifecycle = new AbortController();
  const { signal } = lifecycle;

  let currentButton = null;
  let activeMenu = null;
  let menuAbortController = null;
  let toastEl = null;
  let toastTimeout = 0;
  let currentSpeed = 1.0;
  let preferredSpeed = 1.0;
  let isApplyingSpeed = false;
  let lastVideoId = null;
  let enforcedForVideoId = null;
  let boundVideo = null;
  let videoAbortController = null;
  let lastSpeedKeypressTime = 0;
  let lastNavigatedTime = Date.now();
  let lastNativeSettingsClickTime = 0;
  let isPointerDownOnVideo = false;
  let enforcementTimer = null;
  let storageDebounceTimer = null;
  let isKilled = false;
  let isInjectingSpeedButton = false;
  let lastAdEndTime = 0;
  let lastWasAdShowing = false;

  function getCurrentVideoId() {
    return window.CineGlowPlayer?.videoId || new URLSearchParams(window.location.search).get('v') || 'default';
  }

  function getMainVideo(player = null) {
    if (window.CineGlowPlayer?.video) return window.CineGlowPlayer.video;
    const p = player || window.CineGlowPlayer?.player || document.getElementById('movie_player') || document.querySelector('.html5-video-player');
    if (p) {
      const v = p.querySelector('video.html5-main-video') || p.querySelector('video');
      if (v) return v;
    }
    return document.querySelector('#movie_player video.html5-main-video') ||
           document.querySelector('#movie_player video') ||
           document.querySelector('video.html5-main-video') ||
           document.querySelector('video');
  }

  function isMainPlayerVideo(video) {
    if (!video) return false;
    if (window.CineGlowPlayer?.video && window.CineGlowPlayer.video === video) return true;
    return Boolean(video.classList?.contains('html5-main-video') && video.closest?.('#movie_player'));
  }

  function isAdActive() {
    if (window.CineGlowPlayer?.isAdShowing) return true;
    const player = window.CineGlowPlayer?.player || document.querySelector('#movie_player, #shorts-player, .html5-video-player');
    return Boolean(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
  }

  function isNativeSpeedMenuOpen() {
    const speedPanels = Array.from(document.querySelectorAll('.ytp-panel-speed'));
    if (speedPanels.some((panel) => {
      if (!panel.getClientRects || panel.getClientRects().length === 0) return false;
      const style = typeof getComputedStyle === 'function' ? getComputedStyle(panel) : panel.style;
      return style.display !== 'none' && style.visibility !== 'hidden';
    })) {
      return true;
    }
    return Array.from(document.querySelectorAll('.ytp-settings-menu')).some((menu) => {
      if (!menu.getClientRects || menu.getClientRects().length === 0) return false;
      const style = typeof getComputedStyle === 'function' ? getComputedStyle(menu) : menu.style;
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      return Boolean(menu.querySelector?.('.ytp-panel-speed') && !menu.querySelector?.('.ytp-quality-menu'));
    });
  }

  let holdTo2xUntil = 0;
  let pendingReadyCleanup = null;
  let hasUserAdjustedSpeed = false;

  function checkAdActive() {
    if (isAdActive()) {
      lastAdEndTime = Date.now();
      return true;
    }
    return false;
  }

  let adSpeedIntent = null;
  function trackAdSpeedInput(e) {
    const video = getMainVideo();
    if (!e.isTrusted || !video || video.hasAttribute('data-cineglow-sponsor-ff')) return;
    const step = e.type === 'click' ? 0 : (e.key === '>' || e.key === '.' ? 1 : -1);
    const boosted = window.CineGlowAdBlock?.isAutomaticAdRate?.(video);
    window.CineGlowAdBlock?.cancelRateRecovery?.(video);
    adSpeedIntent = { video, src: video.currentSrc, rate: video.playbackRate, step, boosted, at: Date.now() };
  }

  function confirmAdSpeed(video) {
    const intent = adSpeedIntent;
    adSpeedIntent = null;
    const rate = video.playbackRate;
    if (window.CineGlowAdBlock?.isAutomaticAdRate?.(video)) return;
    if (!checkAdActive() || video !== getMainVideo() || video.currentSrc !== intent.src ||
        Date.now() - intent.at >= 600 || video.readyState < 2 || isApplyingSpeed ||
        video.hasAttribute('data-cineglow-sponsor-ff') || !(rate >= 0.1 && rate <= 10)) return;
    if (rate === 2 && (isPointerDownOnVideo ||
        document.querySelector('.ytp-speedmaster-overlay')?.getClientRects().length)) return;
    // A key YouTube ignored can be followed by an automatic return from 16x to 1x.
    const from = intent.boosted || intent.rate > 15 ? 1 : intent.rate;
    if (rate === intent.rate || (intent.step && (rate - from) * intent.step <= 0)) return;
    clearEnforcementTimers();
    setPlaybackSpeed(rate);
  }

  window.addEventListener('keydown', (e) => {
    if (isKilled || !isContextValid()) return;
    if (e.key === '<' || e.key === '>' || (e.shiftKey && (e.key === ',' || e.key === '.'))) {
      if (e.ctrlKey || e.altKey || e.metaKey || e.target?.closest?.('input, textarea, [contenteditable]')) return;
      if (checkAdActive()) return trackAdSpeedInput(e);
      lastSpeedKeypressTime = Date.now();
    }
  }, { capture: true, passive: true, signal });

  window.addEventListener('pointerdown', (e) => {
    if (e?.button !== undefined && e.button !== 0) return;
    const t = e?.target;
    if (!t || t === document || t === window || t.closest?.('#movie_player, #shorts-player, .html5-video-player')) {
      isPointerDownOnVideo = true;
    }
  }, { passive: true, signal });

  const clearPointerDown = () => {
    if (isPointerDownOnVideo) {
      const v = getMainVideo();
      if (v && v.playbackRate === 2.0 && preferredSpeed !== 2.0) {
        holdTo2xUntil = Date.now() + 1200;
      }
    }
    isPointerDownOnVideo = false;
  };
  window.addEventListener('pointerup', clearPointerDown, { passive: true, signal });
  window.addEventListener('pointercancel', clearPointerDown, { passive: true, signal });
  window.addEventListener('blur', clearPointerDown, { passive: true, signal });
  window.addEventListener('contextmenu', clearPointerDown, { passive: true, signal });

  document.addEventListener('click', (e) => {
    if (isAdActive()) {
      if (e.target?.closest?.('.ytp-menuitem')?.closest('.ytp-panel-speed') ||
          e.target?.closest?.('.ytp-variable-speed-panel-preset-button, .ytp-variable-speed-panel-increment-button')) {
        trackAdSpeedInput(e);
      }
      return;
    }
    if (e.target?.closest?.('.ytp-settings-menu, .ytp-panel-speed, .ytp-settings-button, .ytp-menuitem')) {
      lastNativeSettingsClickTime = Date.now();
      clearEnforcementTimers();
    }
  }, { capture: true, signal });

  function clearEnforcementTimers() {
    if (enforcementTimer) {
      clearTimeout(enforcementTimer);
      enforcementTimer = null;
    }
    if (pendingReadyCleanup) {
      pendingReadyCleanup();
      pendingReadyCleanup = null;
    }
  }

  function isContextValid() {
    try {
      if (typeof chrome === 'undefined') return true;
      if (!chrome.runtime || !chrome.runtime.id) return false;
      if (typeof chrome.runtime.getManifest === 'function') {
        return Boolean(chrome.runtime.getManifest());
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function checkContextOrTeardown() {
    if (!isContextValid()) {
      try { teardownKillSwitch(); } catch (_) {}
      return false;
    }
    return true;
  }

  async function safeStorageGet(defaults) {
    try {
      if (!isContextValid() || typeof chrome === 'undefined' || !chrome.storage?.sync?.get) return defaults;
      return (await chrome.storage.sync.get(defaults).catch(() => defaults)) || defaults;
    } catch (_) {
      return defaults;
    }
  }

  function safeStorageSet(items) {
    if (storageDebounceTimer) {
      clearTimeout(storageDebounceTimer);
      storageDebounceTimer = null;
    }
    try {
      if (!isContextValid() || typeof chrome === 'undefined' || !chrome.storage?.sync?.set) return;
      chrome.storage.sync.set(items)?.catch?.(() => {});
    } catch (_) {}
  }

  function safeStorageSetDebounced(items, delay = SYNC_THROTTLE_MS) {
    if (storageDebounceTimer) clearTimeout(storageDebounceTimer);
    storageDebounceTimer = setTimeout(() => {
      storageDebounceTimer = null;
      safeStorageSet(items);
    }, delay);
  }

  function removeExistingButton() {
    closeMenu();
    document.querySelectorAll(`.${SPEED_BUTTON_CLASS}`).forEach((el) => el.remove());
    currentButton = null;
    window.CineGlowToolbar?.cleanupToolbarIfEmpty?.();
  }

  function formatSpeed(rate) {
    if (rate === 1) return '1.0×';
    if (Number.isInteger(rate)) return `${rate}.0×`;
    const rounded = Math.round(rate * 100) / 100;
    if (Math.round(rounded * 10) === rounded * 10) {
      return `${rounded.toFixed(1)}×`;
    }
    return `${rounded.toFixed(2)}×`;
  }

  // Noto Emoji, weight 400. Copyright 2013 Google LLC. Glyphs use a Y-up axis.
  // SIL Open Font License 1.1: https://github.com/google/fonts/blob/main/ofl/notoemoji/OFL.txt
  const SPEED_SYMBOLS = {
    turtle: {
      viewBox: '60 -1780 2480 2140',
      path: 'M1427 -290Q1356 -290 1315 -272Q1274 -254 1239 -213Q1218 -188 1211 -124.5Q1204 -61 1204 24L851 46Q854 24 854 6Q854 -92 799 -138.5Q744 -185 619 -185Q554 -185 497 -166Q440 -147 405.5 -109.5Q371 -72 371 -17Q371 37 389 86.5Q407 136 424 173Q283 253 206.5 380Q130 507 130 660Q130 813 202 934Q274 1055 399.5 1125Q525 1195 686 1195Q884 1195 1020 1087.5Q1156 980 1217 779L1256 650Q1279 574 1330.5 519Q1382 464 1485 464Q1679 464 1814 519Q1949 574 2032.5 657Q2116 740 2154 826.5Q2192 913 2192 977Q2192 1111 2134.5 1229.5Q2077 1348 1973.5 1438.5Q1870 1529 1729.5 1580.5Q1589 1632 1423 1632Q1151 1632 966 1516Q781 1400 674 1158L577 1149Q696 1429 905.5 1569.5Q1115 1710 1423 1710Q1592 1710 1744.5 1658Q1897 1606 2016 1509Q2135 1412 2203.5 1276Q2272 1140 2272 972Q2272 888 2224.5 787Q2177 686 2080.5 594.5Q1984 503 1835.5 444.5Q1687 386 1485 386Q1364 386 1290 448.5Q1216 511 1181 626L1141 755Q1086 934 970.5 1024.5Q855 1115 686 1115Q548 1115 440.5 1056Q333 997 271.5 894.5Q210 792 210 660Q210 513 292.5 394.5Q375 276 529 208Q486 121 468.5 72.5Q451 24 451 -17Q451 -56 498.5 -80.5Q546 -105 619 -105Q712 -105 743 -80Q774 -55 774 6Q774 36 772.5 68Q771 100 767 131L1281 96Q1281 11 1284.5 -48.5Q1288 -108 1294 -155Q1317 -183 1344.5 -196.5Q1372 -210 1427 -210Q1524 -210 1570.5 -175Q1617 -140 1617 -86Q1617 -43 1608.5 16Q1600 75 1580 159Q1612 168 1672 194Q1732 220 1797 255.5Q1862 291 1908 329Q1937 277 1971 247.5Q2005 218 2066 218Q2137 218 2180.5 246Q2224 274 2224 315Q2224 347 2217.5 395Q2211 443 2202 483Q2189 542 2182 591.5Q2175 641 2175 675Q2224 724 2263.5 768.5Q2303 813 2331.5 850.5Q2360 888 2375 917.5Q2390 947 2390 966Q2390 971 2387.5 974Q2385 977 2377 977Q2350 977 2313.5 966.5Q2277 956 2242 937L2204 1007Q2248 1031 2295.5 1044Q2343 1057 2380 1057Q2419 1057 2444.5 1028Q2470 999 2470 960Q2470 906 2412 826Q2354 746 2254 643Q2257 605 2269.5 544.5Q2282 484 2293 422Q2304 360 2304 315Q2304 236 2236 187Q2168 138 2066 138Q1999 138 1957.5 162Q1916 186 1891 219Q1844 188 1782 157.5Q1720 127 1673 110Q1686 48 1691.5 -1Q1697 -50 1697 -86Q1697 -178 1626 -234Q1555 -290 1427 -290ZM633 497Q609 497 573.5 519Q538 541 510.5 569Q483 597 483 616Q483 624 489.5 630.5Q496 637 503 637Q516 637 542 617Q568 597 594.5 577Q621 557 633 557Q651 557 673 570Q695 583 750 623Q767 635 779.5 622.5Q792 610 783 595Q768 571 739.5 548.5Q711 526 681 511.5Q651 497 633 497ZM468 703Q432 703 406.5 732.5Q381 762 381 803Q381 844 406.5 873.5Q432 903 468 903Q503 903 528.5 873.5Q554 844 554 803Q554 762 528.5 732.5Q503 703 468 703ZM808 703Q772 703 746.5 732.5Q721 762 721 803Q721 844 746.5 873.5Q772 903 808 903Q843 903 868.5 873.5Q894 844 894 803Q894 762 868.5 732.5Q843 703 808 703ZM1444 626Q1428 790 1401.5 935Q1375 1080 1349 1174Q1284 1200 1194.5 1221Q1105 1242 959 1270Q931 1241 912.5 1205.5Q894 1170 876 1128L792 1167Q820 1203 846 1247.5Q872 1292 883 1329Q873 1349 851.5 1375.5Q830 1402 810 1421L879 1477Q903 1435 934.5 1406.5Q966 1378 1019 1356Q1072 1334 1159.5 1313Q1247 1292 1383 1266Q1484 1304 1577 1345Q1670 1386 1749 1425Q1761 1449 1772 1490Q1783 1531 1787 1566L1868 1526Q1862 1492 1853 1461Q1844 1430 1830 1401Q1894 1294 1970 1182.5Q2046 1071 2127 975L2060 885Q1998 989 1948 1065Q1898 1141 1852.5 1203Q1807 1265 1757 1325Q1669 1297 1599.5 1267.5Q1530 1238 1450 1184Q1470 1041 1496 905Q1522 769 1554 634ZM1471 584Q1397 584 1327 598Q1257 612 1198 643L1237 712Q1277 687 1339 674.5Q1401 662 1471 662Q1584 662 1694.5 697Q1805 732 1902.5 794.5Q2000 857 2073 941Q2146 1025 2183 1122L2250 1083Q2210 972 2128 880.5Q2046 789 1938 722.5Q1830 656 1709 620Q1588 584 1471 584Z'
    },
    bolt: {
      viewBox: '400 -1810 1800 2220',
      path: 'M766 -340Q738 -340 718 -320.5Q698 -301 698 -272Q698 -256 707 -234.5Q716 -213 744 -167L1147 492H546Q515 492 492.5 512.5Q470 533 470 564Q470 604 501 628L1840 1710Q1857 1724 1871.5 1732Q1886 1740 1900 1740Q1941 1740 1962.5 1706Q1984 1672 1959 1631L1519 913H2054Q2086 913 2108 893Q2130 873 2130 841Q2130 802 2100 777L853 -292Q822 -319 802.5 -329.5Q783 -340 766 -340ZM800 -239 2042 826Q2045 828 2044.5 830.5Q2044 833 2040 833H1383L1869 1628Q1871 1632 1869 1633.5Q1867 1635 1863 1632L558 578Q555 576 555.5 574Q556 572 559 572H1283L792 -232Q788 -239 791 -241.5Q794 -244 800 -239Z'
    },
    rocket: {
      viewBox: '220 -1760 2160 2170',
      path: 'M1126 -340 1023 -82 1138 172Q1047 177 970 225.5Q893 274 845.5 352Q798 430 794 522L526 373L302 464L290 552L551 799L920 862Q997 980 1106 1098.5Q1215 1217 1343.5 1323Q1472 1429 1605 1512Q1738 1595 1864 1642.5Q1990 1690 2094 1690Q2198 1690 2254 1636Q2310 1582 2310 1479Q2310 1384 2262.5 1264Q2215 1144 2133 1013.5Q2051 883 1946 755Q1841 627 1725 515.5Q1609 404 1495 323L1442 -75L1209 -340ZM547 -221 553 -131Q493 -139 442.5 -143.5Q392 -148 343 -148Q375 -89 396 -36.5Q417 16 434 68Q451 120 474.5 158.5Q498 197 535 234Q583 282 653 308.5Q723 335 789 336V256Q734 255 680.5 233Q627 211 592 177Q561 146 543 116.5Q525 87 510 43Q502 18 493 -7.5Q484 -33 473 -60Q501 -57 538 -50.5Q575 -44 624 -33L634 -114Q684 -95 725 -67.5Q766 -40 806 1Q856 53 883 145L960 123Q944 69 921 25Q898 -19 863 -55Q790 -130 716 -165.5Q642 -201 547 -221ZM1001 70Q958 72 905.5 103Q853 134 805 182Q757 230 726 282.5Q695 335 693 378Q738 439 799 484L928 295L1108 176Q1086 145 1059.5 118.5Q1033 92 1001 70ZM519 461 802 618Q813 656 828.5 694.5Q844 733 866 771L588 726L371 519ZM1179 -255 1367 -40 1406 262Q1310 200 1232 184L1108 -82ZM1477 347Q1411 351 1327 399Q1243 447 1156 523Q1104 569 1061 632Q1018 695 991 760.5Q964 826 960 876L1027 924Q1029 884 1052 822.5Q1075 761 1115.5 696.5Q1156 632 1210 582Q1291 507 1375 462.5Q1459 418 1520 414ZM1544 763Q1474 763 1424 813Q1374 863 1374 933Q1374 1004 1424 1053.5Q1474 1103 1544 1103Q1615 1103 1664.5 1053.5Q1714 1004 1714 933Q1714 863 1664.5 813Q1615 763 1544 763ZM1149 247Q1221 247 1313.5 295Q1406 343 1509 425.5Q1612 508 1714.5 614.5Q1817 721 1909.5 838.5Q2002 956 2074.5 1073.5Q2147 1191 2188.5 1296Q2230 1401 2230 1482Q2230 1539 2199 1575.5Q2168 1612 2091 1612Q1993 1612 1865.5 1558.5Q1738 1505 1600.5 1414Q1463 1323 1333.5 1209.5Q1204 1096 1099 974Q994 852 932 737Q870 622 870 530Q870 455 910 390.5Q950 326 1014 286.5Q1078 247 1149 247ZM2093 1008Q2015 1013 1931.5 1052.5Q1848 1092 1780 1159Q1715 1223 1674.5 1309.5Q1634 1396 1629 1484L1709 1488Q1712 1433 1740.5 1357.5Q1769 1282 1836 1217Q1902 1153 1972 1122Q2042 1091 2097 1088Z'
    }
  };

  function showSpeedToast(player, rate) {
    if (!player) return;
    if (!toastEl || !player.contains(toastEl)) {
      toastEl?.remove();
      toastEl = document.createElement('div');
      toastEl.className = 'cineglow-speed-toast';
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('fill', 'currentColor');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('transform', 'scale(1 -1)');
      svg.appendChild(path);
      toastEl.appendChild(svg);
      toastEl.appendChild(document.createElement('span'));
      player.appendChild(toastEl);
    }
    const symbol = rate < 1 ? 'turtle' : rate > 2 ? 'rocket' : 'bolt';
    const [svg, label] = toastEl.children;
    if (svg.getAttribute('data-symbol') !== symbol) {
      svg.setAttribute('data-symbol', symbol);
      svg.setAttribute('viewBox', SPEED_SYMBOLS[symbol].viewBox);
      svg.children[0].setAttribute('d', SPEED_SYMBOLS[symbol].path);
    }
    label.textContent = `${formatSpeed(rate)} Speed`;
    toastEl.classList.add('visible');

    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      toastEl?.classList.remove('visible');
    }, 900);
  }

  function enforcePlaybackSpeed(video, showToast = false) {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown()) return;
    const targetVideo = video || getMainVideo();
    if (!targetVideo || targetVideo.playbackRate > 15 ||
        (!showToast && window.CineGlowAdBlock?.isAutomaticAdRate?.(targetVideo))) return;

    if (!showToast && (isPointerDownOnVideo || document.querySelector('.ytp-speedmaster-overlay, .ytp-speedmaster-label')) && targetVideo.playbackRate === 2.0 && preferredSpeed !== 2.0) {
      return;
    }

    const targetSpeed = preferredSpeed;
    const isBufferingInitial = !showToast && targetVideo.readyState !== undefined && targetVideo.readyState < 2;

    if (targetVideo.defaultPlaybackRate !== targetSpeed) {
      try { targetVideo.defaultPlaybackRate = targetSpeed; } catch (_) {}
    }

    if (!isBufferingInitial && (targetVideo.playbackRate !== targetSpeed || targetVideo.defaultPlaybackRate !== targetSpeed)) {
      isApplyingSpeed = true;
      try {
        targetVideo.playbackRate = targetSpeed;
        targetVideo.defaultPlaybackRate = targetSpeed;
      } catch (_) {}

      if (targetSpeed <= 2.0 && (targetVideo.readyState === undefined || targetVideo.readyState >= 2)) {
        const player = document.getElementById('movie_player');
        if (player && typeof player.setPlaybackRate === 'function') {
          try {
            if (typeof player.getPlaybackRate !== 'function' || player.getPlaybackRate() !== targetSpeed) {
              player.setPlaybackRate(targetSpeed);
            }
          } catch (_) {}
        }
      }
      enforcedForVideoId = getCurrentVideoId();
      queueMicrotask(() => { isApplyingSpeed = false; });
    }

    if (window.location?.origin) {
      try {
        window.postMessage({ type: 'CINEGLOW_SET_PREFERRED_SPEED', speed: targetSpeed }, window.location.origin);
      } catch (_) {}
    }

    currentSpeed = targetSpeed;
    updateButtonLabel(targetSpeed);
    if (activeMenu) syncMenuControls(targetSpeed);
    if (showToast) {
      showSpeedToast(document.getElementById('movie_player'), targetSpeed);
    }
  }

  function scheduleSpeedEnforcement(video, delay = 150) {
    if (isKilled || window.CineGlowKilled) return;
    if (!checkContextOrTeardown() || checkAdActive()) return;

    if ((Date.now() - lastNativeSettingsClickTime) < 1200 || isNativeSpeedMenuOpen()) {
      return;
    }

    const v = video || getMainVideo();
    if (!v) return;
    if (v.playbackRate === preferredSpeed) return;

    if (v.readyState !== undefined && v.readyState < 2) {
      try { v.defaultPlaybackRate = preferredSpeed; } catch (_) {}
      if (pendingReadyCleanup) {
        pendingReadyCleanup();
        pendingReadyCleanup = null;
      }
      const onReady = () => {
        if (pendingReadyCleanup) {
          pendingReadyCleanup();
          pendingReadyCleanup = null;
        }
        if (!isKilled && !checkAdActive() && !isNativeSpeedMenuOpen() && v.playbackRate !== preferredSpeed && (v.readyState === undefined || v.readyState >= 2)) {
          enforcePlaybackSpeed(v);
        }
      };
      v.addEventListener('canplay', onReady, { once: true, passive: true });
      v.addEventListener('playing', onReady, { once: true, passive: true });
      pendingReadyCleanup = () => {
        v.removeEventListener('canplay', onReady);
        v.removeEventListener('playing', onReady);
      };
      return;
    }

    clearEnforcementTimers();
    enforcementTimer = setTimeout(() => {
      enforcementTimer = null;
      if (isKilled || window.CineGlowKilled || !checkContextOrTeardown() || checkAdActive()) return;
      if ((Date.now() - lastNativeSettingsClickTime) < 1200 || isNativeSpeedMenuOpen()) return;
      if (v.playbackRate !== preferredSpeed && v.playbackRate <= 15) {
        enforcePlaybackSpeed(v);
      }
    }, delay);

    if (v.playbackRate !== preferredSpeed && v.playbackRate <= 15) {
      enforcePlaybackSpeed(v);
    }
  }

  function setPlaybackSpeed(rate, updateStorage = true) {
    if (isKilled || window.CineGlowKilled || !checkContextOrTeardown()) return;
    rate = Math.min(Math.max(Math.round(rate * 100) / 100, 0.1), 10.0);
    hasUserAdjustedSpeed = true;
    currentSpeed = rate;
    preferredSpeed = rate;
    enforcedForVideoId = getCurrentVideoId();

    const video = getMainVideo();
    if (video && isAdActive()) window.CineGlowAdBlock?.cancelRateRecovery?.(video);
    enforcePlaybackSpeed(video, true);

    if (updateStorage) {
      safeStorageSet({ preferredSpeed: rate });
    }
  }

  function updateButtonLabel(rate) {
    if (!currentButton) return;
    const badge = currentButton.querySelector('.cineglow-speed-badge');
    if (badge) {
      badge.textContent = rate === 1 ? '1×' : (rate >= 10 ? '10×' : `${rate}×`);
    }
    currentButton.title = `Playback Speed: ${formatSpeed(rate)} (Click to adjust scale)`;
  }

  function closeMenu() {
    if (menuAbortController) {
      menuAbortController.abort();
      menuAbortController = null;
    }
    if (activeMenu) {
      activeMenu.closest?.('.cineglow-floating-toolbar')?.classList.remove('cineglow-menu-open');
      activeMenu.remove();
      activeMenu = null;
    }
  }

  function syncMenuControls(rate, skipSlider = null) {
    if (!activeMenu) return;
    const rateDisplay = activeMenu.querySelector('.cineglow-speed-current-val');
    const scale0Slider = activeMenu.querySelector('.cineglow-scale0-slider');
    const scale1Slider = activeMenu.querySelector('.cineglow-scale1-slider');
    const scale2Slider = activeMenu.querySelector('.cineglow-scale2-slider');
    const scale0Val = activeMenu.querySelector('.cineglow-scale0-val');
    const scale1Val = activeMenu.querySelector('.cineglow-scale1-val');
    const scale2Val = activeMenu.querySelector('.cineglow-scale2-val');
    const scale0Box = activeMenu.querySelector('.cineglow-scale0-box');
    const scale1Box = activeMenu.querySelector('.cineglow-scale1-box');
    const scale2Box = activeMenu.querySelector('.cineglow-scale2-box');

    if (rateDisplay) rateDisplay.textContent = formatSpeed(rate);

    if (rate < 1.0) {
      if (scale0Slider && scale0Slider !== skipSlider) scale0Slider.value = rate;
      if (scale1Slider && scale1Slider !== skipSlider) scale1Slider.value = 1.0;
      if (scale2Slider && scale2Slider !== skipSlider) scale2Slider.value = 2.0;

      if (scale0Val) scale0Val.textContent = formatSpeed(rate);
      if (scale1Val) scale1Val.textContent = '1.0×';
      if (scale2Val) scale2Val.textContent = '2.0×';

      scale0Box?.classList.add('scale-active');
      scale1Box?.classList.remove('scale-active');
      scale2Box?.classList.remove('scale-active');
    } else if (rate <= 2.0) {
      if (scale0Slider && scale0Slider !== skipSlider) scale0Slider.value = 1.0;
      if (scale1Slider && scale1Slider !== skipSlider) scale1Slider.value = rate;
      if (scale2Slider && scale2Slider !== skipSlider) scale2Slider.value = 2.0;

      if (scale0Val) scale0Val.textContent = '1.0×';
      if (scale1Val) scale1Val.textContent = formatSpeed(rate);
      if (scale2Val) scale2Val.textContent = '2.0×';

      scale0Box?.classList.remove('scale-active');
      scale1Box?.classList.add('scale-active');
      scale2Box?.classList.remove('scale-active');
    } else {
      if (scale0Slider && scale0Slider !== skipSlider) scale0Slider.value = 1.0;
      if (scale1Slider && scale1Slider !== skipSlider) scale1Slider.value = 2.0;
      if (scale2Slider && scale2Slider !== skipSlider) scale2Slider.value = rate;

      if (scale0Val) scale0Val.textContent = '1.0×';
      if (scale1Val) scale1Val.textContent = '2.0×';
      if (scale2Val) scale2Val.textContent = formatSpeed(rate);

      scale0Box?.classList.remove('scale-active');
      scale1Box?.classList.remove('scale-active');
      scale2Box?.classList.add('scale-active');
    }

    activeMenu.querySelectorAll('.cineglow-preset-pill').forEach((btn) => {
      const pVal = parseFloat(btn.dataset.speed);
      btn.classList.toggle('active', Math.abs(pVal - rate) < 0.04);
    });
  }

  function buildScaleBox({ boxClass, sliderClass, valClass, title, initialValText, min, max, step, initialVal, isActive, ticks }) {
    const box = document.createElement('div');
    box.className = `cineglow-scale-box ${boxClass} ${isActive ? 'scale-active' : ''}`;

    const row = document.createElement('div');
    row.className = 'cineglow-scale-row';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'cineglow-scale-name';
    nameSpan.textContent = title;
    const valSpan = document.createElement('span');
    valSpan.className = `cineglow-scale-val ${valClass}`;
    valSpan.textContent = initialValText;
    row.appendChild(nameSpan);
    row.appendChild(valSpan);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = `cineglow-scale-slider ${sliderClass}`;
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(initialVal);

    const ruler = document.createElement('div');
    ruler.className = 'cineglow-scale-ruler';
    for (const tick of ticks) {
      const s = document.createElement('span');
      s.textContent = tick;
      ruler.appendChild(s);
    }

    box.appendChild(row);
    box.appendChild(slider);
    box.appendChild(ruler);
    return { box, slider };
  }

  function openSpeedMenu(anchorBtn, player) {
    if (activeMenu) {
      const wasConnected = Boolean(activeMenu.isConnected || activeMenu.parentElement);
      closeMenu();
      if (wasConnected) return;
    }

    menuAbortController = new AbortController();
    const menuSig = menuAbortController.signal;

    const menu = document.createElement('div');
    menu.className = 'cineglow-speed-menu';

    ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend'].forEach((evtType) => {
      menu.addEventListener(evtType, (e) => e.stopPropagation(), { signal: menuSig });
    });

    const header = document.createElement('div');
    header.className = 'cineglow-speed-header';

    const headerLeft = document.createElement('div');
    headerLeft.className = 'cineglow-speed-header-left';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'cineglow-speed-header-icon');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', SPEED_ICON_PATH);
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    const titleSpan = document.createElement('span');
    titleSpan.className = 'cineglow-speed-header-title';
    titleSpan.textContent = 'Playback Speed';
    headerLeft.appendChild(svg);
    headerLeft.appendChild(titleSpan);

    const headerRight = document.createElement('div');
    headerRight.className = 'cineglow-speed-header-right';
    const valSpan = document.createElement('span');
    valSpan.className = 'cineglow-speed-current-val';
    valSpan.textContent = formatSpeed(currentSpeed);
    valSpan.title = 'Click to reset to 1.0×';
    valSpan.style.cursor = 'pointer';
    valSpan.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setPlaybackSpeed(1.0);
    }, { signal: menuSig });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'cineglow-speed-reset-btn';
    resetBtn.title = 'Reset to normal speed (1.0×)';
    resetBtn.textContent = 'Reset';

    ['pointerdown', 'mousedown', 'touchstart'].forEach((evtType) => {
      resetBtn.addEventListener(evtType, (e) => e.stopPropagation(), { signal: menuSig });
    });

    resetBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      setPlaybackSpeed(1.0);
    }, { signal: menuSig });

    resetBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setPlaybackSpeed(1.0);
      }
    }, { signal: menuSig });

    headerRight.appendChild(valSpan);
    headerRight.appendChild(resetBtn);

    header.appendChild(headerLeft);
    header.appendChild(headerRight);
    menu.appendChild(header);

    const s0Obj = buildScaleBox({
      boxClass: 'cineglow-scale0-box',
      sliderClass: 'cineglow-scale0-slider',
      valClass: 'cineglow-scale0-val',
      title: 'Slow-Mo Scale (0.1× – 1.0×)',
      initialValText: currentSpeed < 1.0 ? formatSpeed(currentSpeed) : '1.0×',
      min: 0.1,
      max: 1.0,
      step: 0.05,
      initialVal: currentSpeed < 1.0 ? currentSpeed : 1.0,
      isActive: currentSpeed < 1.0,
      ticks: ['0.1×', '0.25×', '0.5×', '0.75×', '1.0×']
    });
    menu.appendChild(s0Obj.box);

    const s1Obj = buildScaleBox({
      boxClass: 'cineglow-scale1-box',
      sliderClass: 'cineglow-scale1-slider',
      valClass: 'cineglow-scale1-val',
      title: 'Precision Scale (1.0× – 2.0×)',
      initialValText: currentSpeed >= 1.0 && currentSpeed <= 2.0 ? formatSpeed(currentSpeed) : (currentSpeed < 1.0 ? '1.0×' : '2.0×'),
      min: 1.0,
      max: 2.0,
      step: 0.05,
      initialVal: Math.min(Math.max(currentSpeed, 1.0), 2.0),
      isActive: currentSpeed >= 1.0 && currentSpeed <= 2.0,
      ticks: ['1.0×', '1.25×', '1.5×', '1.75×', '2.0×']
    });
    menu.appendChild(s1Obj.box);

    const s2Obj = buildScaleBox({
      boxClass: 'cineglow-scale2-box',
      sliderClass: 'cineglow-scale2-slider',
      valClass: 'cineglow-scale2-val',
      title: 'Turbo Scale (2.0× – 10.0×)',
      initialValText: currentSpeed >= 2.0 ? formatSpeed(currentSpeed) : '2.0×',
      min: 2.0,
      max: 10.0,
      step: 0.2,
      initialVal: Math.max(currentSpeed, 2.0),
      isActive: currentSpeed > 2.0,
      ticks: ['2×', '4×', '6×', '8×', '10×']
    });
    menu.appendChild(s2Obj.box);

    const presetsRow = document.createElement('div');
    presetsRow.className = 'cineglow-presets-row';
    PRESET_SPEEDS.forEach((p) => {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = `cineglow-preset-pill ${Math.abs(p - currentSpeed) < 0.04 ? 'active' : ''}`;
      pill.dataset.speed = String(p);
      pill.textContent = p === 1 ? '1×' : `${p}×`;
      pill.title = `${formatSpeed(p)} Speed`;
      ['pointerdown', 'mousedown', 'touchstart'].forEach((evtType) => {
        pill.addEventListener(evtType, (e) => e.stopPropagation(), { signal: menuSig });
      });
      pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPlaybackSpeed(p);
      }, { signal: menuSig });
      presetsRow.appendChild(pill);
    });
    menu.appendChild(presetsRow);

    const applySliderSpeed = (val, sourceSlider = null) => {
      const rate = Math.min(Math.max(Math.round(val * 100) / 100, 0.1), 10.0);
      currentSpeed = rate;
      preferredSpeed = rate;
      enforcedForVideoId = getCurrentVideoId();
      const v = getMainVideo();
      if (v) {
        if (isAdActive()) window.CineGlowAdBlock?.cancelRateRecovery?.(v);
        isApplyingSpeed = true;
        try {
          v.playbackRate = rate;
          v.defaultPlaybackRate = rate;
        } catch (_) {}
        queueMicrotask(() => { isApplyingSpeed = false; });
      }
      updateButtonLabel(rate);
      syncMenuControls(rate, sourceSlider);
      safeStorageSetDebounced({ preferredSpeed: rate }, SYNC_THROTTLE_MS);
    };

    [s0Obj.slider, s1Obj.slider, s2Obj.slider].forEach((sl) => {
      sl.addEventListener('input', (e) => {
        e.stopPropagation();
        applySliderSpeed(parseFloat(sl.value), sl);
      }, { signal: menuSig });
      sl.addEventListener('change', (e) => {
        e.stopPropagation();
        setPlaybackSpeed(parseFloat(sl.value));
      }, { signal: menuSig });
    });

    s0Obj.box.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      applySliderSpeed(Math.min(Math.max(Math.round((currentSpeed + delta) * 100) / 100, 0.1), 1.0));
    }, { passive: false, signal: menuSig });

    s1Obj.box.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.05 : -0.05;
      applySliderSpeed(Math.min(Math.max(Math.round((currentSpeed + delta) * 100) / 100, 1.0), 2.0));
    }, { passive: false, signal: menuSig });

    s2Obj.box.addEventListener('wheel', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? 0.2 : -0.2;
      applySliderSpeed(Math.min(Math.max(Math.round((currentSpeed + delta) * 10) / 10, 2.0), 10.0));
    }, { passive: false, signal: menuSig });

    const toolbar = anchorBtn.closest('.cineglow-floating-toolbar') || player;
    toolbar.appendChild(menu);
    toolbar.classList.add('cineglow-menu-open');
    toolbar.classList.remove('cineglow-toolbar-hidden');
    activeMenu = menu;

    queueMicrotask(() => {
      if (activeMenu === menu && menuAbortController) {
        document.addEventListener('click', (e) => {
          if (!menu.contains(e.target) && (!anchorBtn || !anchorBtn.contains(e.target))) {
            closeMenu();
          }
        }, { signal: menuSig });
      }
    });
  }

  function injectSpeedButton(playerManager) {
    if (isKilled || window.CineGlowKilled || !checkContextOrTeardown() || !playerManager) return;
    try {
      const { player, isWatchPage, video } = playerManager;
      if (!isWatchPage || !player) {
        removeExistingButton();
        return;
      }

      const toolbar = window.CineGlowToolbar?.getOrCreateToolbar?.(player) || (() => {
        let tb = player.querySelector('.cineglow-floating-toolbar');
        if (!tb) {
          tb = document.createElement('div');
          tb.className = 'cineglow-floating-toolbar cineglow-vertical-toolbar';
          player.appendChild(tb);
        }
        return tb;
      })();
      if (!toolbar || isKilled) return;

      if (currentButton && toolbar.contains(currentButton)) {
        bindVideoListeners(video);
        return;
      }

      removeExistingButton();

      toolbar.querySelectorAll(`.${SPEED_BUTTON_CLASS}`).forEach((el) => el.remove());

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ytp-button ${SPEED_BUTTON_CLASS}`;
      btn.title = `Playback Speed: ${formatSpeed(currentSpeed)} (Click for speed scales)`;
      btn.setAttribute('aria-label', 'Playback Speed');

      const inner = document.createElement('div');
      inner.className = 'cineglow-speed-inner';

      const xmlns = 'http://www.w3.org/2000/svg';
      const svgElem = document.createElementNS(xmlns, 'svg');
      svgElem.setAttribute('viewBox', '0 0 24 24');
      svgElem.setAttribute('width', '100%');
      svgElem.setAttribute('height', '100%');
      svgElem.setAttribute('class', 'cineglow-speed-icon');

      const pathEl = document.createElementNS(xmlns, 'path');
      pathEl.setAttribute('d', SPEED_ICON_PATH);
      pathEl.setAttribute('fill', 'currentColor');
      svgElem.appendChild(pathEl);

      const badge = document.createElement('span');
      badge.className = 'cineglow-speed-badge';
      badge.textContent = currentSpeed === 1 ? '1×' : `${currentSpeed}×`;

      inner.appendChild(svgElem);
      inner.appendChild(badge);
      btn.appendChild(inner);

      ['pointerdown', 'mousedown', 'touchstart'].forEach((evtType) => {
        btn.addEventListener(evtType, (e) => e.stopPropagation(), { signal });
      });

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openSpeedMenu(btn, player);
      }, { signal });

      btn.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setPlaybackSpeed(1.0);
      }, { signal });

      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openSpeedMenu(btn, player);
      }, { signal });

      const screenshotBtn = toolbar.querySelector('.cineglow-screenshot-button');
      const recordWrapper = toolbar.querySelector('.cineglow-record-wrapper');
      const pipBtn = toolbar.querySelector('.cineglow-pip-button');
      if (screenshotBtn) {
        toolbar.insertBefore(btn, screenshotBtn);
      } else if (recordWrapper) {
        toolbar.insertBefore(btn, recordWrapper);
      } else if (pipBtn) {
        toolbar.insertBefore(btn, pipBtn);
      } else {
        toolbar.appendChild(btn);
      }

      currentButton = btn;
      bindVideoListeners(video);
    } catch (err) {
      console.warn('[CineGlow Speed] Failed to inject speed button:', err);
    }
  }

  function handleVideoRateChange(video) {
    if (isKilled || !checkContextOrTeardown()) return;
    if (video.playbackRate > 15 || window.CineGlowAdBlock?.isAutomaticAdRate?.(video)) {
      lastAdEndTime = Date.now();
      return;
    }
    if (checkAdActive() || isApplyingSpeed) return;

    const isHoldTo2x = (isPointerDownOnVideo || Boolean(document.querySelector('.ytp-speedmaster-overlay, .ytp-speedmaster-label'))) && video.playbackRate === 2.0 && preferredSpeed !== 2.0;
    if (isHoldTo2x) {
      holdTo2xUntil = Date.now() + 1200;
      return;
    }

    const isHotkeyPress = (Date.now() - lastSpeedKeypressTime) < 600;
    const isNativeSettingsAction = (Date.now() - lastNativeSettingsClickTime) < 1200 || isNativeSpeedMenuOpen();
    const isAdTransition = (Date.now() - lastAdEndTime) < 1500 || checkAdActive();
    const isHoldTo2xRelease = Date.now() < holdTo2xUntil;
    const vid = getCurrentVideoId();

    // Deterministic check: if we haven't enforced preferredSpeed on this video yet, YouTube's
    // initial rate=1.0 is a load reset rather than a user action (unless user used hotkey/menu).
    if (video.playbackRate === 1.0 && preferredSpeed !== 1.0) {
      if (video.readyState !== undefined && video.readyState < 2) {
        try { video.defaultPlaybackRate = preferredSpeed; } catch (_) {}
        scheduleSpeedEnforcement(video);
        return;
      }

      if ((isAdTransition || isHoldTo2xRelease || enforcedForVideoId !== vid) && !isHotkeyPress && !isNativeSettingsAction) {
        holdTo2xUntil = 0;
        enforcePlaybackSpeed(video);
        scheduleSpeedEnforcement(video);
        return;
      }

      clearEnforcementTimers();
      hasUserAdjustedSpeed = true;
      currentSpeed = 1.0;
      preferredSpeed = 1.0;
      enforcedForVideoId = vid;
      updateButtonLabel(1.0);
      if (activeMenu) syncMenuControls(1.0);
      safeStorageSet({ preferredSpeed: 1.0 });
      return;
    }

    if (isNativeSettingsAction) {
      clearEnforcementTimers();
    }

    hasUserAdjustedSpeed = true;
    currentSpeed = video.playbackRate;
    preferredSpeed = video.playbackRate;
    enforcedForVideoId = vid;
    updateButtonLabel(currentSpeed);
    if (activeMenu) syncMenuControls(currentSpeed);
    safeStorageSetDebounced({ preferredSpeed: currentSpeed }, SYNC_THROTTLE_MS);
  }

  function unbindVideoListeners() {
    if (videoAbortController) {
      videoAbortController.abort();
      videoAbortController = null;
    }
    boundVideo = null;
  }

  function bindVideoListeners(video) {
    if (!video || !isMainPlayerVideo(video)) return;
    if (video === boundVideo) {
      if (preferredSpeed !== 1.0) scheduleSpeedEnforcement(video);
      return;
    }
    unbindVideoListeners();
    boundVideo = video;
    videoAbortController = new AbortController();
    const vSig = videoAbortController.signal;

    const onRateChange = () => handleVideoRateChange(video);

    const onReady = () => {
      if (checkContextOrTeardown() && preferredSpeed !== 1.0) scheduleSpeedEnforcement(video);
    };

    video.addEventListener('ratechange', onRateChange, { passive: true, signal: vSig });
    video.addEventListener('loadedmetadata', onReady, { passive: true, signal: vSig });
    video.addEventListener('canplay', onReady, { passive: true, signal: vSig });
    video.addEventListener('playing', onReady, { passive: true, signal: vSig });

    if (preferredSpeed !== 1.0) {
      scheduleSpeedEnforcement(video);
    }
  }

  const onDocumentNavigation = () => {
    if (isKilled || !checkContextOrTeardown()) return;
    adSpeedIntent = null;
    lastNavigatedTime = Date.now();
    enforcedForVideoId = null;
    const video = getMainVideo();
    if (video && preferredSpeed !== 1.0) scheduleSpeedEnforcement(video);
  };
  document.addEventListener('yt-navigate-finish', onDocumentNavigation, { passive: true, signal });
  document.addEventListener('yt-page-data-updated', onDocumentNavigation, { passive: true, signal });
  document.addEventListener('yt-navigate-start', onDocumentNavigation, { passive: true, signal });

  const onCaptureMediaEvent = (e) => {
    if (isKilled || !checkContextOrTeardown()) return;
    const target = e.target;
    if (!target) return;
    const tag = (target.tagName || target.nodeName || '').toUpperCase();
    if (tag !== 'VIDEO') return;
    if (target === adSpeedIntent?.video) {
      if (e.type === 'ratechange') confirmAdSpeed(target);
      else if (e.type === 'loadedmetadata') adSpeedIntent = null;
    }
    if (target.playbackRate > 15 || window.CineGlowAdBlock?.isAutomaticAdRate?.(target)) {
      lastAdEndTime = Date.now();
      return;
    }
    if (checkAdActive()) return;

    if (!isMainPlayerVideo(target)) return;

    if (e.type === 'ratechange') {
      handleVideoRateChange(target);
    } else {
      if (preferredSpeed !== 1.0) {
        scheduleSpeedEnforcement(target);
      }
    }
  };

  document.addEventListener('ratechange', onCaptureMediaEvent, { capture: true, signal });
  document.addEventListener('emptied', e => {
    if (e.target === adSpeedIntent?.video) adSpeedIntent = null;
  }, { capture: true, signal });
  document.addEventListener('loadedmetadata', onCaptureMediaEvent, { capture: true, signal });
  document.addEventListener('canplay', onCaptureMediaEvent, { capture: true, signal });
  document.addEventListener('play', onCaptureMediaEvent, { capture: true, signal });
  document.addEventListener('playing', onCaptureMediaEvent, { capture: true, signal });

  const handleStorageChange = (changes, area) => {
    if (isKilled || window.CineGlowKilled || !checkContextOrTeardown()) return;
    if (area === 'sync' && changes.preferredSpeed) {
      const newRate = changes.preferredSpeed.newValue;
      if (typeof newRate === 'number' && newRate !== currentSpeed) {
        setPlaybackSpeed(newRate, false);
      }
    }
  };
  chrome.storage?.onChanged?.addListener(handleStorageChange);

  function teardownKillSwitch() {
    if (isKilled) return;
    isKilled = true;
    window.CineGlowKilled = true;

    chrome.storage?.onChanged?.removeListener(handleStorageChange);
    unbindVideoListeners();
    clearEnforcementTimers();
    if (storageDebounceTimer) {
      clearTimeout(storageDebounceTimer);
      storageDebounceTimer = null;
    }

    lifecycle.abort();
    clearTimeout(toastTimeout);
    toastEl?.remove();
    toastEl = null;
    removeExistingButton();
  }

  chrome.runtime?.onMessage?.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'AURA_EMERGENCY_KILL_SWITCH') {
      teardownKillSwitch();
      if (!window._cineglowKillEventFired) {
        window._cineglowKillEventFired = true;
        window.dispatchEvent(new CustomEvent('cineglow:kill-switch', { detail: message }));
      }
      sendResponse?.({ success: true, script: 'speed-button.js' });
    }
  });

  window.addEventListener('cineglow:kill-switch', teardownKillSwitch, { once: true });
  window.CineGlowSpeedTeardown = teardownKillSwitch;
  window.CineGlowSpeed = {
    get currentSpeed() { return currentSpeed; },
    get preferredSpeed() { return preferredSpeed; },
    get lastNavigatedTime() { return lastNavigatedTime; },
    set lastNavigatedTime(val) { lastNavigatedTime = val; },
    get lastAdEndTime() { return lastAdEndTime; },
    set lastAdEndTime(val) { lastAdEndTime = val; },
    setPlaybackSpeed,
    enforcePlaybackSpeed,
    scheduleSpeedEnforcement,
    teardownKillSwitch
  };

  if (window.CineGlowPlayer) {
    window.CineGlowPlayer.addEventListener('state-change', (e) => {
      if (isKilled || !checkContextOrTeardown()) return;
      const state = e?.detail;
      if (!state) return;
      if (state.isAdShowing) {
        lastAdEndTime = Date.now();
      } else if (lastWasAdShowing) {
        adSpeedIntent = null;
        lastAdEndTime = Date.now();
        if (state.video && preferredSpeed !== 1.0) {
          scheduleSpeedEnforcement(state.video);
        }
      }
      lastWasAdShowing = Boolean(state.isAdShowing);
      if (state.isWatchPage && state.player) {
        if (!currentButton || !state.player.contains(currentButton)) {
          injectSpeedButton(state);
        } else if (state.video) {
          bindVideoListeners(state.video);
        }
        if (state.videoId && state.videoId !== lastVideoId) {
          lastVideoId = state.videoId;
          lastNavigatedTime = Date.now();
          enforcedForVideoId = null;
          if (preferredSpeed !== 1.0) scheduleSpeedEnforcement(state.video);
        }
      } else {
        removeExistingButton();
      }
    }, { signal });

    injectSpeedButton(window.CineGlowPlayer);

    document.addEventListener('yt-navigate-finish', () => {
      setTimeout(() => {
        if (!isKilled && window.CineGlowPlayer?.isWatchPage) {
          injectSpeedButton(window.CineGlowPlayer);
        }
      }, 250);
    }, { signal, passive: true });
  }

  safeStorageGet({ preferredSpeed: 1.0 }).then((stored) => {
    if (isKilled || !isContextValid()) return;
    if (!hasUserAdjustedSpeed && !storageDebounceTimer && typeof stored?.preferredSpeed === 'number') {
      if (stored.preferredSpeed > 10.0 || stored.preferredSpeed < 0.1) {
        preferredSpeed = 1.0;
        safeStorageSet({ preferredSpeed: 1.0 });
      } else {
        preferredSpeed = stored.preferredSpeed;
      }
      currentSpeed = preferredSpeed;
      updateButtonLabel(currentSpeed);
      if (activeMenu) syncMenuControls(currentSpeed);
      const video = window.CineGlowPlayer?.video || document.querySelector('#movie_player video.html5-main-video');
      if (video && preferredSpeed !== 1.0) scheduleSpeedEnforcement(video);
    }
    if (window.CineGlowPlayer && !isKilled) {
      injectSpeedButton(window.CineGlowPlayer);
    }
  }).catch(() => {});
})();

