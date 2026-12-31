{
  description = "zanni — visual components extracted from figar.org. One so far: boil.";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    figaro-forms = {
      url = "github:jack-work/figaro-forms/v0.28.1";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
      figaro-forms,
      ...
    }:
    let
      version = (builtins.fromJSON (builtins.readFile ./assets/manifest.json)).version;
    in
    {
      lib.pixelate =
        {
          pkgs,
          src,
          size ? 96,
          colors ? 64,
          name ? "pixel.png",
          saturation ? 100,
          tint ? null,
          tintAmount ? 20,
          levels ? "4%,96%",
        }:
        let
          tone = pkgs.lib.optionalString (tint != null)
            "-modulate 100,${toString saturation} -fill '${tint}' -colorize ${toString tintAmount}% -level ${levels}";
        in
        pkgs.runCommand name { nativeBuildInputs = [ pkgs.imagemagick ]; } ''
          magick ${src} -auto-orient \
            -resize ${toString size}x${toString size}^ \
            -gravity center -extent ${toString size}x${toString size} \
            ${tone} \
            -colors ${toString colors} -strip PNG8:$out
        '';

      lib.mkTreeSite =
        {
          pkgs,
          data,
          asOf,
          livingDetail ? false,
          noindex ? true,
          title ? null,
          editBase ? null,
          trees ? null,
          name ? "tree-site",
        }:
        pkgs.runCommand name { nativeBuildInputs = [ pkgs.nodejs ]; } ''
          node ${./bin/tree-site.mjs} \
            --template ${self.packages.${pkgs.system}.tree-page} \
            --data ${data} \
            --out $out \
            --as-of ${toString asOf} \
            --living-detail ${if livingDetail then "keep" else "drop"} \
            --noindex ${if noindex then "on" else "off"} \
            ${pkgs.lib.optionalString (title != null) "--title ${pkgs.lib.escapeShellArg title}"} \
            ${pkgs.lib.optionalString (editBase != null) "--edit-base ${pkgs.lib.escapeShellArg editBase}"} \
            ${pkgs.lib.optionalString (trees != null) "--trees ${pkgs.lib.escapeShellArg trees}"}
        '';

      lib.mkBoiledSite =
        {
          pkgs,
          pname,
          src,
          version ? "0.1.0",
          components ? [ "boil" ],
          pages ? [ "index.html" ],
          files ? { },
        }:
        let
          zanni = self.packages.${pkgs.system}.default;
          flags = pkgs.lib.concatMapStringsSep " " (c: "--component ${c}") components;
        in
        pkgs.stdenv.mkDerivation {
          inherit pname version src;
          nativeBuildInputs = [ zanni ];
          dontConfigure = true;
          dontBuild = true;
          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp -r . $out/
            chmod -R u+w $out
            ${pkgs.lib.concatStringsSep "\n" (
              pkgs.lib.mapAttrsToList (n: v: "cp -r ${v} \"$out/${n}\"") files
            )}
            for page in ${pkgs.lib.escapeShellArgs pages}; do
              zanni-inline ${flags} "$out/$page" -o "$out/$page.zanni"
              mv "$out/$page.zanni" "$out/$page"
              zanni-check "$out/$page"
            done
            runHook postInstall
          '';
        };
    }
    // flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        gateway = figaro-forms.packages.${system}.bridge;
        fuzzPython = pkgs.python3.withPackages (ps: [ ps.playwright ]);
        benchPython = pkgs.python3.withPackages (ps: [ ps.playwright ps.brotli ]);
        tier = name: members: pkgs.linkFarm "zanni-${name}"
          (pkgs.lib.mapAttrsToList (n: path: { name = n; inherit path; }) members);
        everyCheck = pkgs.lib.removeAttrs self.checks.${system} [ "quick" "release" ];
        webSource = extra: pkgs.lib.cleanSourceWith {
          name = "zanni-source";
          src = ./.;
          filter = path: type:
            let
              rel = pkgs.lib.removePrefix (toString ./.) (toString path);
              top = builtins.elemAt (pkgs.lib.splitString "/" rel) 1;
              base = baseNameOf path;
            in
            rel == "" || rel == "/test" || rel == "/test/figchat-server.js" || rel == "/test/wave1" || pkgs.lib.hasPrefix "/test/wave1/fixtures" rel || pkgs.lib.hasPrefix "/test/fixtures" rel
              || (builtins.elem top ([ "web" "packages" "assets" "bin" "examples" ] ++ extra) && !(builtins.elem base [ "node_modules" "dist" ]));
        };
        speechKit = pkgs.runCommand "figfuzz-speech-kit" { } ''
          mkdir $out
          cp ${./test/fuzz/fake-speech.ts} $out/
          ln -s ${gateway}/lib/node_modules $out/node_modules
        '';
      in
      {
        packages.default = pkgs.stdenv.mkDerivation {
          pname = "zanni";
          inherit version;
          src = ./.;
          nativeBuildInputs = [ pkgs.makeWrapper ];
          dontConfigure = true;
          dontBuild = true;
          installPhase = ''
            runHook preInstall
            mkdir -p $out/bin $out/libexec $out/share/zanni
            cp -r assets $out/share/zanni/assets
            cp -r docs $out/share/zanni/docs
            for b in zanni-inline zanni-check; do
              install -Dm755 bin/$b $out/libexec/$b
              makeWrapper ${pkgs.nodejs}/bin/node $out/bin/$b \
                --add-flags $out/libexec/$b \
                --set-default ZANNI_ASSETS $out/share/zanni/assets
            done
            runHook postInstall
          '';
        };

        packages.assets = pkgs.runCommand "zanni-assets-${version}" { } ''
          mkdir -p $out
          cp -r ${./assets}/. $out/
        '';

        packages.figchat-shell = pkgs.buildNpmPackage {
          pname = "figchat-shell";
          inherit version;
          ZANNI_VERSION = version;
          FIG_REV = self.shortRev or "dirty";
          src = webSource [ ];
          sourceRoot = "zanni-source/web";
          nodejs = pkgs.nodejs_24;
          npmDepsHash = "sha256-UvACABLoCBCmgfSrfVUq2zHgXvSPPtzMyivtL2JSr9w=";
          makeCacheWritable = true;
          doCheck = false;
          installPhase = ''
            runHook preInstall
            node ../bin/figchat-bundle $out dist
            runHook postInstall
          '';
        };

        packages.fig-rows = pkgs.runCommand "fig-rows" { nativeBuildInputs = [ pkgs.makeWrapper ]; } ''
          mkdir -p $out/share $out/bin
          cp -r ${./test/chain} $out/share/chain
          cp ${./test/handsfree-capture-rig.js} $out/share/handsfree-capture-rig.js
          makeWrapper ${pkgs.python3.withPackages (ps: [ ps.playwright ps.websockets ])}/bin/python3 $out/bin/fig-rows \
            --add-flags $out/share/chain/rows.py \
            --set PYTHONDONTWRITEBYTECODE 1 \
            --set PLAYWRIGHT_BROWSERS_PATH ${pkgs.playwright-driver.browsers} \
            --set PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS true \
            --set FONTCONFIG_FILE ${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts pkgs.noto-fonts pkgs.noto-fonts-color-emoji ]; }} \
            --set LD_LIBRARY_PATH ${pkgs.mesa}/lib:${pkgs.libglvnd}/lib \
            --set __EGL_VENDOR_LIBRARY_FILENAMES ${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json \
            --set LIBGL_ALWAYS_SOFTWARE 1 \
            --set EGL_PLATFORM surfaceless
        '';

        packages.order-page = self.packages.${system}.figchat-shell.overrideAttrs (old: {
          pname = "zanni-order-page";
          npmBuildScript = "build:order";
          installPhase = ''
            runHook preInstall
            cp -r dist-order $out
            runHook postInstall
          '';
        });

        packages.asks-page = self.packages.${system}.figchat-shell.overrideAttrs (old: {
          pname = "zanni-asks-page";
          npmBuildScript = "build:asks";
          installPhase = ''
            runHook preInstall
            cp -r dist-asks $out
            runHook postInstall
          '';
        });

        packages.speech-page = self.packages.${system}.figchat-shell.overrideAttrs (old: {
          pname = "zanni-speech-page";
          npmBuildScript = "build:speech";
          installPhase = ''
            runHook preInstall
            cp -r dist-speech $out
            runHook postInstall
          '';
        });

        packages.tree-page = self.packages.${system}.figchat-shell.overrideAttrs (old: {
          pname = "zanni-tree-page";
          npmBuildScript = "build:tree";
          installPhase = ''
            runHook preInstall
            cp -r dist-tree $out
            runHook postInstall
          '';
        });

        packages.tree-demo = self.lib.mkTreeSite { inherit pkgs; data = ./web/tree/fixture.json; asOf = 2026; name = "tree-demo"; };
        packages.tree-demo-trees = self.lib.mkTreeSite { inherit pkgs; data = ./web/tree/fixture.json; asOf = 2026; trees = "quillfeather"; name = "tree-demo-trees"; };

        checks.tree-site =
          let
            site = self.packages.${system}.tree-demo;
          in
          pkgs.runCommand "zanni-tree-site-test" {
            nativeBuildInputs = [ pkgs.nodejs (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
            PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
            PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
            FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
          } ''
            ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
            set -o pipefail
            export HOME=$TMPDIR
            node ${./test/tree-site.test.mjs} ${./bin/tree-site.mjs} ${./web/tree/fixture.json} ${site} ${./test/fixtures/tree-map.json} ${./test/fixtures/tree-templates.json} 2>&1 | tee $TMPDIR/node.log
            env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless \
              timeout 600 python3 -u ${./test/tree.test.py} ${site} ${./test/fixtures/tree-browser.json} ${./assets/v2/tokens/theme/tree.tokens.json} 2>&1 | tee $TMPDIR/browser.log
            env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless \
              timeout 600 python3 -u ${./test/tree-edit.test.py} ${site} ${./test/fixtures/tree-edit-browser.json} 2>&1 | tee $TMPDIR/edit.log
            env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless \
              timeout 600 python3 -u ${./test/tree-trees.test.py} ${self.packages.${system}.tree-demo-trees} ${./test/fixtures/tree-trees-browser.json} ${./web/tree/fixture.json} 2>&1 | tee $TMPDIR/trees.log
            env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless \
              timeout 600 python3 -u ${./test/tree-form.test.py} ${self.packages.${system}.tree-demo-trees} ${./test/fixtures/tree-form-browser.json} 2>&1 | tee $TMPDIR/form.log
            cat $TMPDIR/node.log $TMPDIR/browser.log $TMPDIR/edit.log $TMPDIR/trees.log $TMPDIR/form.log > $out
          '';

        checks.asks-page = pkgs.runCommand "zanni-asks-page-check" {
          nativeBuildInputs = [ pkgs.nodejs ];
        } ''
          node ${./test/built-page.mjs} ${./test/fixtures/built-pages.json} asks ${self.packages.${system}.asks-page}
          touch $out
        '';

        checks.speech-page = pkgs.runCommand "zanni-speech-page-check" {
          nativeBuildInputs = [ pkgs.nodejs pkgs.openssl (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FIGCHAT_PAGE_REUSE = "1";
          PYTHONUNBUFFERED = "1";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir -p $out
          node ${./test/built-page.mjs} ${./test/fixtures/built-pages.json} speech ${self.packages.${system}.speech-page} ${self.packages.${system}.figchat-shell} | tee $out/log.txt
          openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=127.0.0.1 -addext subjectAltName=IP:127.0.0.1 -keyout $TMPDIR/key.pem -out $TMPDIR/cert.pem
          export LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib
          export __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json
          export LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          cp -r ${./test} test
          SITE_CERT=$TMPDIR/cert.pem SITE_KEY=$TMPDIR/key.pem python3 test/speech-page.test.py ${self.packages.${system}.speech-page} test/fixtures/speech-page.json 2>&1 | tee -a $out/log.txt
        '';

        packages.zanni-react = pkgs.buildNpmPackage {
          pname = "zanni-react";
          inherit version;
          src = pkgs.lib.cleanSourceWith {
            name = "zanni-source";
            src = ./.;
            filter = path: type:
              let
                rel = pkgs.lib.removePrefix (toString ./.) (toString path);
                top = builtins.elemAt (pkgs.lib.splitString "/" rel) 1;
                base = baseNameOf path;
              in
              rel == "" || (builtins.elem top [ "web" "packages" "assets" "bin" ] && !(builtins.elem base [ "node_modules" "dist" "dist-react" "dist-react-speech" "dist-react-jotai" "dist-runtime" "dist-types" ]));
          };
          sourceRoot = "zanni-source/web";
          nodejs = pkgs.nodejs_24;
          npmDepsHash = "sha256-UvACABLoCBCmgfSrfVUq2zHgXvSPPtzMyivtL2JSr9w=";
          makeCacheWritable = true;
          dontNpmBuild = true;
          dontBuild = true;
          installPhase = ''
            runHook preInstall
            node ../bin/zanni-react-build $out
            node ../bin/zanni-react-exports $out
            node ../bin/zanni-react-check $out
            runHook postInstall
          '';
        };

        packages.example = pkgs.runCommand "zanni-example-card" {
          nativeBuildInputs = [ self.packages.${system}.default ];
        } ''
          mkdir -p $out
          zanni-inline ${./examples/card.src.html} -o $out/card.html
          zanni-check $out/card.html
        '';

        checks.unit = pkgs.runCommand "zanni-unit" {
          nativeBuildInputs = [ pkgs.nodejs pkgs.python3 ];
        } ''
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          cp -r ${./test} test
          cp -r ${./bin} bin
          cp -r ${./packages} packages
          mkdir web
          cp -r ${./web/vendor} web/vendor
          cp -r ${./web/worker} web/worker
          cp ${./web/package.json} web/package.json
          cp ${./web/package-lock.json} web/package-lock.json
          chmod -R u+w assets examples test bin web
          patchShebangs bin
          for t in test/*.test.js; do
            echo "== $t"
            node $t
          done
          touch $out
        '';

        checks.line-length = pkgs.runCommand "zanni-line-length" {
          nativeBuildInputs = [ pkgs.nodejs ];
        } ''
          set -o pipefail
          mkdir web
          cp -r ${./assets} assets
          cp -r ${./web/src} web/src
          node ${./bin/zanni-line-length} --root . --config ${./line-length.json} | tee $out
        '';

        checks.signin = pkgs.runCommand "zanni-signin-drift" {
          nativeBuildInputs = [ pkgs.bash pkgs.diffutils ];
        } ''
          mkdir source
          cp -r ${./assets} source/assets
          cp -r ${./bin} source/bin
          cp -r ${./pages} source/pages
          chmod -R u+w source/pages
          bash source/bin/zanni-signin
          diff -r ${./pages/signin/z} source/pages/signin/z
          touch $out
        '';

        checks.web-unit = self.packages.${system}.figchat-shell.overrideAttrs (old: {
          pname = "zanni-web-unit";
          src = webSource [ "docs" "flake.nix" ];
          doCheck = true;
          checkPhase = ''
            runHook preCheck
            npm test
            runHook postCheck
          '';
          installPhase = "touch $out";
        });

        packages.order-site = self.lib.mkBoiledSite {
          inherit pkgs version;
          pname = "zanni-order-site";
          src = ./examples/order-site;
          components = [ "gesso" "fontpack" "rotolo" "registro" "strati" "albero" "ordine" ];
        };

        checks.order-site = pkgs.runCommand "zanni-order-site-check" {
          nativeBuildInputs = [ pkgs.gnugrep ];
        } ''
          if grep -nEi '<script|<style|[[:space:]]on[a-z]+=|[[:space:]]style=' ${./examples/order-site/index.html}; then
            echo "the authored order page carries an inline script, style or handler"; exit 1
          fi
          if grep -nE 'innerHTML|outerHTML|insertAdjacentHTML|document\.write' ${./assets/ordine/ordine.js} ${./assets/strati/strati.js} ${./assets/albero/albero.js}; then
            echo "ordine or strati writes text as markup"; exit 1
          fi
          grep -q 'data-ordine="hierarchy"' ${self.packages.${system}.order-site}/index.html
          touch $out
        '';

        checks.fontpack-stylesheet = pkgs.runCommand "zanni-fontpack-stylesheet" {
          nativeBuildInputs = [ pkgs.nodejs pkgs.diffutils ];
        } ''
          node ${./assets/fontpack/fontpack.gen.js} > built.css
          diff -u ${./assets/fontpack/fonts.css} built.css \
            || { echo "assets/fontpack/fonts.css is stale: node assets/fontpack/fontpack.gen.js > assets/fontpack/fonts.css"; exit 1; }
          touch $out
        '';

        checks.zanni-react = pkgs.runCommand "zanni-react-check" {
          nativeBuildInputs = [ pkgs.nodejs ];
        } ''
          cp -r ${./bin} bin
          cp -r ${./assets} assets
          chmod -R u+w bin assets
          bundle=${self.packages.${system}.zanni-react}
          node bin/zanni-react-check $bundle
          mkdir -p immutable/fixtures
          cp ${./test/immutable-assets.test.mjs} immutable/check.mjs
          cp ${./test/fixtures/immutable-assets.json} immutable/fixtures/immutable-assets.json
          node immutable/check.mjs
          cp -r $bundle poisoned
          chmod -R u+w poisoned
          at() { node -p 'JSON.parse(fs.readFileSync(process.argv[1] + "/manifest.json")).paths[process.argv[2]]' $bundle $1; }
          react=$(at react) runtime=$(at runtime) jotai=$(at react-jotai)
          printf '%s' 'document.body.innerHTML = "<script>x</script>";' >> poisoned/$react/index.js
          if node bin/zanni-react-check poisoned 2> err; then echo "an inline script went through"; exit 1; fi
          grep -q "does not match SHA256SUMS" err
          grep -q "carries a script tag" err
          cp -r $bundle reused
          chmod -R u+w reused
          printf '\n' >> reused/$react/index.js
          (cd reused/$react && sha256sum $(cut -c67- SHA256SUMS) > sums && mv sums SHA256SUMS)
          if node bin/zanni-react-check reused 2> err; then echo "changed bytes kept their public path"; exit 1; fi
          grep -q "$react does not carry the hash of its bytes" err
          cp -r $bundle poisoned-runtime
          chmod -R u+w poisoned-runtime
          printf '%s' 'eval("1");' >> poisoned-runtime/$runtime/react.js
          if node bin/zanni-react-check poisoned-runtime 2> err; then echo "an eval in the runtime went through"; exit 1; fi
          grep -q "runtime/react.js does not match SHA256SUMS" err
          grep -q "runtime/react.js carries eval" err
          cp -r $bundle poisoned-notice
          chmod -R u+w poisoned-notice
          printf '%s\n' 'altered' > poisoned-notice/$react/KaTeX-LICENSE.txt
          if node bin/zanni-react-check poisoned-notice 2> err; then echo "an altered KaTeX notice went through"; exit 1; fi
          grep -q "react KaTeX notice differs" err
          rm poisoned-notice/$jotai/KaTeX-LICENSE.txt
          if node bin/zanni-react-check poisoned-notice 2> err; then echo "a missing KaTeX notice went through"; exit 1; fi
          grep -q "react-jotai holds .*expected .*KaTeX-LICENSE.txt" err
          touch $out
        '';

        checks.example = pkgs.runCommand "zanni-check-example" {
          nativeBuildInputs = [ self.packages.${system}.default pkgs.diffutils ];
        } ''
          zanni-inline ${./examples/card.src.html} -o built.html
          zanni-check built.html
          diff -u ${./examples/card.html} built.html \
            || { echo "examples/card.html is stale: copy the card.html of nix build .#example over it"; exit 1; }
          touch $out
        '';

        checks.figaro-404 = pkgs.runCommand "zanni-figaro-404-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.fonttools ps.brotli ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir tree && cd tree
          cp -r ${./assets} assets
          cp -r ${./bin} bin
          cp -r ${./pages} pages
          cp -r ${./test} test
          chmod -R u+w .
          python3 test/figaro-404.test.py 2>&1 | tee $out
        '';

        checks.parla = pkgs.runCommand "zanni-parla-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/parla.test.py} examples/parla.html 2>&1 | tee $out
        '';

        checks.filo = pkgs.runCommand "zanni-filo-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/filo.test.py} examples/filo.html ${./test/fixtures/filo-audio-controls.json} 2>&1 | tee $out
        '';

        checks.ordine-view = pkgs.runCommand "zanni-ordine-view-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/ordine-view.test.py} examples/ordine.html 2>&1 | tee $out
          python3 ${./test/ordine-phone.test.py} examples/ordine.html ${./test/fixtures/ordine-phone.json} 2>&1 | tee -a $out
        '';

        checks.proscenio = pkgs.runCommand "zanni-proscenio-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/proscenio.test.py} examples/proscenio.html 2>&1 | tee $out
        '';

        checks.shell = pkgs.runCommand "zanni-shell-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir -p tree/test
          cp -r ${./assets} tree/assets
          cp -r ${./examples} tree/examples
          cp ${./test/shell.test.py} tree/test/shell.test.py
          python3 tree/test/shell.test.py ${self.packages.${system}.zanni-react} 2>&1 | tee $out
        '';

        checks.bacchetta = pkgs.runCommand "zanni-bacchetta-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/bacchetta.test.py} examples/bacchetta.html 2>&1 | tee $out
        '';

        checks.filo-captions = pkgs.runCommand "zanni-filo-captions-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir -p site/test/fixtures
          cp -r ${./assets} site/assets
          cp -r ${./examples} site/examples
          cp -r ${./test/fixtures/filo-captions} site/test/fixtures/filo-captions
          python3 ${./test/filo-captions.test.py} site ${./test/fixtures/filo-native-captions.json} 2>&1 | tee $out
        '';

        checks.bacchetta-subtitles = pkgs.runCommand "zanni-bacchetta-subtitles-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir site
          cp -r ${./assets} site/assets
          cp -r ${./examples} site/examples
          python3 ${./test/bacchetta-subtitles.test.py} site ${./test/fixtures/bacchetta-subtitles.json} 2>&1 | tee $out
        '';

        checks.filo-remote = pkgs.runCommand "zanni-filo-remote-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          mkdir site
          cp -r ${./assets} site/assets
          cp -r ${./examples} site/examples
          python3 ${./test/filo-remote.test.py} site ${./test/fixtures/filo-remote-keys.json} 2>&1 | tee $out
        '';

        checks.registro = pkgs.runCommand "zanni-registro-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/registro.test.py} examples/registro.html 2>&1 | tee $out
        '';

        checks.themes = pkgs.runCommand "zanni-themes-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/themes.test.py} . ${./test/fixtures/themes.json} 2>&1 | tee $out
        '';

        checks.tips = pkgs.runCommand "zanni-tips-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/tips.test.py} examples/tips.html 2>&1 | tee $out
        '';

        checks.usage = pkgs.runCommand "zanni-usage-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/usage.test.py} examples/usage.html 2>&1 | tee $out
        '';

        checks.placet = pkgs.runCommand "zanni-placet-test" {
          nativeBuildInputs = [ pkgs.nodejs (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          cp -r ${./test} test
          cp -r ${./bin} bin
          chmod -R u+w assets examples test bin
          python3 test/placet.test.py examples/placet.html 2>&1 | tee $out
        '';

        checks.figchat = pkgs.runCommand "zanni-figchat-test" {
          nativeBuildInputs = [ pkgs.nodejs (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FIGCHAT_PAGE_REUSE = "1";
          PYTHONUNBUFFERED = "1";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          cp -r ${./test} test
          cp -r ${./bin} bin
          cp -r ${./packages} packages
          mkdir web
          cp -r ${./web/vendor} web/vendor
          cp -r ${./web/worker} web/worker
          cp ${./web/package.json} web/package.json
          cp ${./web/package-lock.json} web/package-lock.json
          chmod -R u+w assets examples test bin web
          mkdir -p $out
          export ZANNI_TIMINGS=$TMPDIR/timings.jsonl ZANNI_REV=${self.shortRev or self.dirtyShortRev or "dirty"}
          python3 test/figchat.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/standalone.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/ios-composer.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/rotation.test.py ${self.packages.${system}.figchat-shell} ${./test/fixtures/rotation.json} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/drawer-flash.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          python3 test/handsfree.test.py ${self.packages.${system}.figchat-shell} ${./test/fixtures/handsfree-browser.json} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless REPS=1 python3 test/handsfree-capture.test.py ${self.packages.${system}.figchat-shell} ${./test/fixtures/handsfree-capture.json} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/audio-session.test.py ${self.packages.${system}.figchat-shell} ${./web/test/fixtures/audio-session-ownership.json} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/drawer-touch.test.py ${self.packages.${system}.figchat-shell} test/fixtures/drawer-touch.json 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/figaro-find.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/notify.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/pictures.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/beside.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/msg-tap.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/formula-browser.test.py ${self.packages.${system}.figchat-shell} ${./web/test/fixtures/formula-render.json} ${self.packages.${system}.zanni-react} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/msg-tap-row.test.py ${self.packages.${system}.figchat-shell} 2>&1 | tee -a $out/log.txt
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless python3 test/speech-page.test.py ${self.packages.${system}.figchat-shell} test/fixtures/speech-page.json 2>&1 | tee -a $out/log.txt
          python3 test/timing.py $ZANNI_TIMINGS $out/timings.json
        '';

        checks.figchat-wave1 = pkgs.runCommand "zanni-figchat-wave1-test" {
          nativeBuildInputs = [ pkgs.nodejs (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FIGCHAT_PAGE_REUSE = "1";
          PYTHONUNBUFFERED = "1";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts pkgs.noto-fonts-color-emoji pkgs.noto-fonts-cjk-sans pkgs.noto-fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          cp -r ${./test} test
          cp -r ${./bench} bench
          chmod -R u+w assets examples test bench
          mkdir -p $out
          export ZANNI_TIMINGS=$TMPDIR/timings.jsonl ZANNI_REV=${self.shortRev or self.dirtyShortRev or "dirty"}
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless bash test/wave1/run.sh ${self.packages.${system}.figchat-shell} 2>&1 | tee $out/log.txt
          python3 test/timing.py $ZANNI_TIMINGS $out/timings.json
        '';

        apps.parity = {
          type = "app";
          program = toString (pkgs.writeShellScript "pager-parity" ''
            ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
            export DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent
            for v in ''${!HUSH_@}; do unset "$v"; done
            export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
            export FONTCONFIG_FILE=${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts pkgs.noto-fonts-color-emoji pkgs.noto-fonts-cjk-sans pkgs.noto-fonts ]; }}
            export PARITY_GATEWAY=${gateway}/bin/figaro-gateway
            export PARITY_WS=${gateway}/lib/node_modules/ws
            export LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib
            export __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json
            export LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless
            export PATH=${pkgs.nodejs_24}/bin:$PATH
            cd web
            [ -d node_modules ] || npm ci --ignore-scripts
            npm run build --silent -- --logLevel warn
            npm run build:order --silent -- --logLevel warn
            npm run build:asks --silent -- --logLevel warn
            exec npx playwright test "$@"
          '');
        };

        apps.figchat-fuzz = {
          type = "app";
          program = toString (pkgs.writeShellScript "figchat-fuzz" ''
            ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
            export DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent
            for v in ''${!HUSH_@}; do unset "$v"; done
            export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
            export FONTCONFIG_FILE=${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts pkgs.noto-fonts-color-emoji pkgs.noto-fonts-cjk-sans pkgs.noto-fonts ]; }}
            export FIGFUZZ_GATEWAY=${gateway}/bin/figaro-gateway
            export FIGFUZZ_SPEECH_KIT=${speechKit}
            export PATH=${pkgs.nodejs}/bin:$PATH
            bundle=${self.packages.${system}.figchat-shell}
            exec ${fuzzPython}/bin/python ${./.}/test/fuzz/fuzz.py "$bundle" "$@"
          '');
        };


        apps.perf = {
          type = "app";
          program = toString (pkgs.writeShellScript "zanni-perf" ''
            ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
            export DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent
            for v in ''${!HUSH_@}; do unset "$v"; done
            export PLAYWRIGHT_BROWSERS_PATH=${pkgs.playwright-driver.browsers}
            export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
            export FONTCONFIG_FILE=${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts pkgs.noto-fonts-color-emoji pkgs.noto-fonts-cjk-sans pkgs.noto-fonts ]; }}
            export FIGFUZZ_GATEWAY=${gateway}/bin/figaro-gateway
            export FIGFUZZ_SPEECH_KIT=${speechKit}
            export PYTHONDONTWRITEBYTECODE=1
            export PATH=${pkgs.nodejs}/bin:${benchPython}/bin:$PATH
            export BUNDLE=${self.packages.${system}.figchat-shell}
            exec ${pkgs.flock}/bin/flock /tmp/zanni-perf.lock ${pkgs.writeShellScript "zanni-perf-run" ''
              set -u -o pipefail
              work=$(mktemp -d)
              trap 'rm -rf "$work"' EXIT
              cd "$work"
              cp -r ${./assets} assets
              cp -r ${./examples} examples
              cp -r ${./test} test
              cp -r ${./bench} bench
              chmod -R u+w assets examples test bench
              export LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless
              export ZANNI_TIMINGS="$work/timings.jsonl" ZANNI_REV=${self.shortRev or self.dirtyShortRev or "dirty"}
              rc=0
              python3 bench/figchat_bench.py "$BUNDLE" --sha ${self.shortRev or self.dirtyShortRev or "dirty"} --out "$work/result.json" || rc=$?
              python3 bench/check.py "$work/result.json" bench/budgets.json || rc=$?
              python3 test/fuzz/regress/run.py "$BUNDLE" || rc=$?
              for c in composer gestures network audio paced scale scroll drawer keyboard standalone; do
                python3 test/fuzz/fuzz.py "$BUNDLE" --campaign $c --seed 1 --runs 2 --steps 25 --no-shrink --regress-dir "$work/found" || rc=$?
              done
              python3 test/timing.py "$work/timings.jsonl" "''${ZANNI_PERF_OUT:-$OLDPWD}/zanni-timings.json"
              cp "$work/result.json" "''${ZANNI_PERF_OUT:-$OLDPWD}/zanni-bench.json" 2>/dev/null || true
              exit $rc
            ''}
          '');
        };

        packages.figchat-bench = pkgs.writeShellApplication {
          name = "figchat-bench";
          runtimeInputs = [ pkgs.nodejs (pkgs.python3.withPackages (ps: [ ps.playwright ps.brotli ])) ];
          runtimeEnv = {
            PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
            PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
            LD_LIBRARY_PATH = "${pkgs.mesa}/lib:${pkgs.libglvnd}/lib";
            __EGL_VENDOR_LIBRARY_FILENAMES = "${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json";
            LIBGL_ALWAYS_SOFTWARE = "1";
            EGL_PLATFORM = "surfaceless";
          };
          text = ''
            ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
            here=''${ZANNI_ROOT:-$PWD}
            case "''${1:-}" in
              check) shift; exec python3 "$here/bench/check.py" "$@" ;;
              chart) shift; exec python3 "$here/bench/chart.py" "$@" ;;
              *) exec python3 "$here/bench/figchat_bench.py" "$@" ;;
            esac
          '';
        };

        checks.sitenav = pkgs.runCommand "zanni-sitenav-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/sitenav.test.py} examples/sitenav.html 2>&1 | tee $out
        '';

        checks.rotolo = pkgs.runCommand "zanni-rotolo-test" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ps.pillow ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          cp -r ${./assets} assets
          cp -r ${./examples} examples
          python3 ${./test/rotolo.test.py} examples/rotolo.html 2>&1 | tee $out
        '';

        checks.webkit-core-limit = pkgs.runCommand "zanni-webkit-core-limit" {
          nativeBuildInputs = [ (pkgs.python3.withPackages (ps: [ ps.playwright ])) ];
          PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
          PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
          FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
        } ''
          ulimit -Sc 0 && ulimit -Hc 0 || { echo core-limit-unset >&2; exit 1; }
          set -o pipefail
          export HOME=$TMPDIR
          echo "builder: $(grep 'Max core file size' /proc/$$/limits)" | tee $out
          env LD_LIBRARY_PATH=${pkgs.mesa}/lib:${pkgs.libglvnd}/lib __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json LIBGL_ALWAYS_SOFTWARE=1 EGL_PLATFORM=surfaceless \
            timeout 300 python3 ${./test/webkit-core-limit.py} 2>&1 | tee -a $out
        '';

        checks.quick = tier "quick" { inherit (everyCheck) unit web-unit fontpack-stylesheet example line-length zanni-react; };
        checks.release = tier "release" everyCheck;

        apps.inline = flake-utils.lib.mkApp {
          drv = self.packages.${system}.default;
          name = "zanni-inline";
        };
        apps.check = flake-utils.lib.mkApp {
          drv = self.packages.${system}.default;
          name = "zanni-check";
        };

        devShells.default = pkgs.mkShell {
          name = "zanni";
          buildInputs = [
            pkgs.nodejs
            pkgs.caddy
          ];
        };
      }
    );
}
