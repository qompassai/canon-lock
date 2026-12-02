# canon-lock — Firebase submission app (TypeScript) — reproducible dev environment via Nix flake.
#
# - `nix develop`      -> dev shell with the pinned toolchain for this
#                         repo's stack (inputs pinned in flake.lock)
# - `nix flake check`  -> evaluates the shell (the hermetic gate this
#                         stack supports today)
#
# Estate pins: nixpkgs is pinned to the same revision across the estate
# (proven by phlow's flake.lock, 2026-12-02).
# Form: devShell only. A sandboxed Node package build needs the
# dependency tree vendored in a nix-fetchable form (e.g. a committed
# node_modules derivation input); the devShell pins the runtime today.
{
  description = "canon-lock — Firebase submission app (TypeScript)";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/7a0f122f5090cf4c2ade2a13a0e229d4e19ba71f";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
      devShell = pkgs.mkShell {
        packages = with pkgs; [
          nodejs
        ];
      };
    in
    {
      devShells.${system}.default = devShell;

      checks.${system}.devShell = devShell;
    };
}
