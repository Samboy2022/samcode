/**
 * Release helper & package-manager manifest generator ([S06] §6–§7, Tasks 8.3 & 8.4).
 *
 * Generates Homebrew formula (`samcode.rb`), Scoop manifest (`samcode.json`),
 * winget manifest (`SamCode.SamCode.yaml`), and AUR `PKGBUILD` from `SHA256SUMS`.
 *
 * Usage:
 *   bun scripts/release.ts --version 1.0.0 --checksums dist/release/SHA256SUMS --out dist/manifests --dry-run
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

export type ReleaseChannel = 'stable' | 'beta' | 'nightly';

export function channelForVersion(version: string): ReleaseChannel {
  const clean = version.replace(/^v/, '');
  if (clean.includes('-nightly')) return 'nightly';
  if (clean.includes('-beta') || clean.includes('-rc') || clean.includes('-alpha')) return 'beta';
  return 'stable';
}

export function npmDistTagForChannel(channel: ReleaseChannel): 'latest' | 'beta' | 'nightly' {
  return channel === 'stable' ? 'latest' : channel;
}

export function parseChecksums(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-fA-F0-9]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (m?.[1] && m[2]) out[m[2]] = m[1].toLowerCase();
  }
  return out;
}

export function generateHomebrewFormula(
  version: string,
  sums: Record<string, string>,
  repo = 'samcode-org/samcode',
): string {
  const v = version.replace(/^v/, '');
  const base = `https://github.com/${repo}/releases/download/v${v}`;
  return `class Samcode < Formula
  desc "The open-source coding agent that works with any model"
  homepage "https://samcode.dev"
  version "${v}"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "${base}/samcode-darwin-arm64.tar.gz"
      sha256 "${sums['samcode-darwin-arm64.tar.gz'] ?? 'REPLACE_SHA256'}"
    else
      url "${base}/samcode-darwin-x64.tar.gz"
      sha256 "${sums['samcode-darwin-x64.tar.gz'] ?? 'REPLACE_SHA256'}"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "${base}/samcode-linux-arm64.tar.gz"
      sha256 "${sums['samcode-linux-arm64.tar.gz'] ?? 'REPLACE_SHA256'}"
    else
      url "${base}/samcode-linux-x64.tar.gz"
      sha256 "${sums['samcode-linux-x64.tar.gz'] ?? 'REPLACE_SHA256'}"
    end
  end

  def install
    bin.install "samcode"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/samcode --version")
  end
end
`;
}

export function generateScoopManifest(
  version: string,
  sums: Record<string, string>,
  repo = 'samcode-org/samcode',
): string {
  const v = version.replace(/^v/, '');
  const base = `https://github.com/${repo}/releases/download/v${v}`;
  return `${JSON.stringify(
    {
      version: v,
      description: 'The open-source coding agent that works with any model.',
      homepage: 'https://samcode.dev',
      license: 'MIT',
      architecture: {
        '64bit': {
          url: `${base}/samcode-windows-x64.zip`,
          hash: sums['samcode-windows-x64.zip'] ?? 'REPLACE_SHA256',
        },
        arm64: {
          url: `${base}/samcode-windows-arm64.zip`,
          hash: sums['samcode-windows-arm64.zip'] ?? 'REPLACE_SHA256',
        },
      },
      bin: 'samcode.exe',
      checkver: { github: `https://github.com/${repo}` },
    },
    null,
    2,
  )}\n`;
}

export function generateAurPkgbuild(
  version: string,
  sums: Record<string, string>,
  repo = 'samcode-org/samcode',
): string {
  const v = version.replace(/^v/, '');
  const base = `https://github.com/${repo}/releases/download/v${v}`;
  return `pkgname=samcode-bin
pkgver=${v.replace(/-/g, '_')}
pkgrel=1
pkgdesc="The open-source coding agent that works with any model"
arch=('x86_64' 'aarch64')
url="https://samcode.dev"
license=('MIT')
provides=('samcode')
conflicts=('samcode')
source_x86_64=("${base}/samcode-linux-x64.tar.gz")
source_aarch64=("${base}/samcode-linux-arm64.tar.gz")
sha256sums_x86_64=('${sums['samcode-linux-x64.tar.gz'] ?? 'SKIP'}')
sha256sums_aarch64=('${sums['samcode-linux-arm64.tar.gz'] ?? 'SKIP'}')

package() {
  install -Dm755 "\${srcdir}/samcode" "\${pkgdir}/usr/bin/samcode"
  install -Dm644 "\${srcdir}/LICENSE" "\${pkgdir}/usr/share/licenses/\${pkgname}/LICENSE"
}
`;
}

export function generateWingetManifest(
  version: string,
  sums: Record<string, string>,
  repo = 'samcode-org/samcode',
): string {
  const v = version.replace(/^v/, '');
  const base = `https://github.com/${repo}/releases/download/v${v}`;
  return `PackageIdentifier: SamCode.SamCode
PackageVersion: ${v}
PackageLocale: en-US
Publisher: SamCode
PackageName: SamCode
License: MIT
ShortDescription: The open-source coding agent that works with any model.
InstallerType: zip
NestedInstallerType: portable
NestedInstallerFiles:
  - RelativeFilePath: samcode.exe
    PortableCommandAlias: samcode
Installers:
  - Architecture: x64
    InstallerUrl: ${base}/samcode-windows-x64.zip
    InstallerSha256: ${(sums['samcode-windows-x64.zip'] ?? 'REPLACE_SHA256').toUpperCase()}
  - Architecture: arm64
    InstallerUrl: ${base}/samcode-windows-arm64.zip
    InstallerSha256: ${(sums['samcode-windows-arm64.zip'] ?? 'REPLACE_SHA256').toUpperCase()}
ManifestType: singleton
ManifestVersion: 1.6.0
`;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      version: { type: 'string', default: '0.0.0' },
      checksums: { type: 'string' },
      out: { type: 'string', default: 'dist/manifests' },
      repo: { type: 'string', default: 'samcode-org/samcode' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const version = values.version ?? '0.0.0';
  const sums =
    values.checksums && existsSync(values.checksums) ? parseChecksums(readFileSync(values.checksums, 'utf8')) : {};
  const outDir = values.out ?? 'dist/manifests';
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'samcode.rb'), generateHomebrewFormula(version, sums, values.repo), 'utf8');
  writeFileSync(join(outDir, 'samcode.json'), generateScoopManifest(version, sums, values.repo), 'utf8');
  writeFileSync(join(outDir, 'PKGBUILD'), generateAurPkgbuild(version, sums, values.repo), 'utf8');
  writeFileSync(join(outDir, 'SamCode.SamCode.yaml'), generateWingetManifest(version, sums, values.repo), 'utf8');
  const channel = channelForVersion(version);
  process.stdout.write(
    `Generated manifests for ${version} (channel=${channel}, npm-tag=${npmDistTagForChannel(channel)}, dryRun=${Boolean(values['dry-run'])}) in ${outDir}\n`,
  );
}
