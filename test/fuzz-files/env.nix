let
  lock = builtins.fromJSON (builtins.readFile ../../flake.lock);
  n = lock.nodes.nixpkgs.locked;
  pkgs = import (builtins.fetchTarball {
    url = "https://github.com/${n.owner}/${n.repo}/archive/${n.rev}.tar.gz";
    sha256 = n.narHash;
  }) { };
  py = pkgs.python3.withPackages (ps: [ ps.flask ps.boto3 ps.markupsafe ps.waitress ps.playwright ]);
in
pkgs.mkShell {
  packages = [ py pkgs.nodejs pkgs.ffmpeg-headless ];
  PLAYWRIGHT_BROWSERS_PATH = pkgs.playwright-driver.browsers;
  PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
  FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
}
