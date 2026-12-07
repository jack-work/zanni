# fuzz-files

Synthetic fuzz and benchmark harness for the files lister page and its zanni chrome (boil, gesso, fontpack). No live data: the tree is generated in `tree.py` and served by the real lister over a fake S3. The lister source is copied to a temporary directory first, so the checkout is never written to.

    LISTER_SOURCE=<checkout of the lister repository>   required (the directory holding lister/)
    FUZZ_PATCH=<patch file>                              apply a patch to the copy before serving

    nix-shell test/fuzz-files/env.nix --run 'python3 test/fuzz-files/fuzz.py [OUTDIR]'
    nix-shell test/fuzz-files/env.nix --run 'python3 test/fuzz-files/httpfuzz.py [OUT.json]'
    nix-shell test/fuzz-files/env.nix --run 'python3 test/fuzz-files/bench.py LABEL [OUT.json]'
    BENCH_NOBOIL=1 ... bench.py                        same with the boil filters switched off after load

Outputs default to a fresh temporary directory. Run these on a quiet machine: bench numbers and the Playwright timing are load sensitive.

- `fuzz.py`: Playwright at 320, 390, 1280, light and dark, over hostile names, deep and long paths, empty and huge directories, upstream failures and the media viewer. Checks horizontal scroll, contrast, link fidelity, crumb order per wrapped row, decorative text read aloud, truncation notice, error pages. Writes `OUTDIR/findings.json`; exits 0 when every finding is listed in `known.json`.
- `known.json`: findings accepted as open, each with the reason. A fixed finding is removed from it in the same change.
- `httpfuzz.py`: raw HTTP at the lister (odd paths, query, headers, cookies, methods, 1500 seeded random paths). Anything 5xx other than the styled 502, a traceback, or a reflected script is an anomaly.
- `bench.py`: server render time, page load, idle CPU (all processes, over 4 s) and scroll frame times on a 10-row and two 2000-entry pages.
