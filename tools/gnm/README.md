# GNM tools (one-off, not part of the site)

These two Python scripts made the files in `site/vendor/gnm/data/` and `test/fixtures/gnm-golden.json`. They are kept so anyone can repeat or check the conversion. Nothing in the repository runs them: not the site, not `npm test`, not CI.

- `convert_gnm.py` turns Google's GNM Head v4.0 weights (`gnm_head.npz`, https://huggingface.co/google/gnm-v4) and the two sampler networks from https://github.com/google/GNM into the browser files. Rounding: identity basis int8, expression and pose float16. Usage and the exact input hash are in the script's first lines.
- `make_golden.py` runs **Google's own Python code** on fixed inputs and writes the reference meshes that `test/gnm.test.mjs` compares the JavaScript port against. It needs `pip install -e` of the Google GNM repository.

Licence: GNM Head is Apache-2.0, Copyright 2026 Google LLC (see `NOTICE` and `site/vendor/gnm/LICENSE-GNM`).
