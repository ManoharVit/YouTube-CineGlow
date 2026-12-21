# YouTube disclosure cases

[hide-ai-dataset.json](hide-ai-dataset.json) pairs page examples with expected results. Label a case positive only when YouTube supplies a disclosure. A tutorial with “AI” in its title and no disclosure should stay visible.

Run `npm run eval:hide-ai` from the root. The dataset requires detection of every confirmed disclosure and allows a false-positive rate of at most 1%.
