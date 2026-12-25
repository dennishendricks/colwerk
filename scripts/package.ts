// `bun run compile` / `bun run desktop`: builds the Nuxt app and packages it for the host system.
//
// Both build `colwerk-server`, a Bun single-file executable with the launcher, the Nitro server and its
// dependencies. `compile` writes it to `dist/colwerk`, where it opens the default browser; `desktop` makes it the
// sidecar of the Tauri app (src-tauri) and writes the app's packages to `dist/`.
import { copyFile, mkdir, readdir, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { duckdbArchive } from './duckdb-archive.ts'
import { writeThirdPartyLicenses } from './licenses.ts'

const mode = process.argv[2]
if (mode !== 'compile' && mode !== 'desktop') {
  console.error('usage: bun scripts/package.ts <compile|desktop> [extra tauri build flags]')
  process.exit(2)
}
const extraArgs = process.argv.slice(3)

const os = process.platform === 'win32' ? 'windows' : process.platform
const windows = os === 'windows'
const cpu = process.arch
const exe = windows ? '.exe' : ''

async function exec(cmd: string[], cwd?: string) {
  console.log(`$ ${cmd.join(' ')}`)
  const code = await Bun.spawn(cmd, { cwd, stdio: ['inherit', 'inherit', 'inherit'] }).exited
  if (code !== 0) process.exit(code)
}

await exec([process.execPath, '--bun', 'nuxt', 'build'])

// DuckDB's native addon comes in one npm package per platform: the host's package is embedded, zstd-compressed,
// and unpacked at the first start (launcher/native.ts).
const duckdbFile = resolve('.output/duckdb.tar.zst')
const { license: duckdbLicense, ...duckdb } = await duckdbArchive(duckdbFile)

// License texts: embedded in every build and placed next to the packages in `dist` for the release.
await writeThirdPartyLicenses('.output/THIRD_PARTY_LICENSES.txt', {
  cargo: mode === 'desktop',
  extra: [{ name: 'DuckDB', version: duckdb.version, license: 'MIT', text: duckdbLicense }],
})
await mkdir('dist', { recursive: true })
await copyFile('LICENSE', 'dist/LICENSE')
await copyFile('.output/THIRD_PARTY_LICENSES.txt', 'dist/THIRD_PARTY_LICENSES.txt')

// The sidecar is named after the Rust target triple of the host, as Tauri expects.
const target = mode === 'desktop' ? (await Bun.$`rustc --print host-tuple`.text()).trim() : ''
const server =
  mode === 'compile' ? resolve(`dist/colwerk${exe}`) : resolve(`src-tauri/binaries/colwerk-server-${target}${exe}`)
await mkdir(resolve(server, '..'), { recursive: true })

// One executable of the launcher and the Nitro server it imports.
const result = await Bun.build({
  entrypoints: ['launcher/main.ts'],
  compile: { outfile: server },
  // Bytecode spares the start parsing the bundle. ESM named explicitly: with bytecode the default is CommonJS, which
  // has no top-level await.
  bytecode: true,
  format: 'esm',
  minify: true,
  define: { COLWERK_DUCKDB: JSON.stringify(JSON.stringify(duckdb)) },
  plugins: [
    {
      name: 'nitro-output',
      setup(b) {
        b.onResolve({ filter: /\/server\/index\.mjs$/ }, () => ({ path: resolve('.output/server/index.mjs') }))
        // The import of launcher/main.ts that gives the embedded archive's path.
        b.onResolve({ filter: /^colwerk:duckdb-archive$/ }, () => ({ path: 'duckdb-archive', namespace: 'colwerk' }))
        b.onLoad({ filter: /.*/, namespace: 'colwerk' }, () => ({
          contents: `import file from ${JSON.stringify(duckdbFile)} with { type: 'file' }\nexport default file`,
          loader: 'js',
        }))
      },
    },
  ],
})
if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

if (mode === 'desktop') {
  const { version } = await Bun.file('package.json').json()
  const name = `Colwerk-${version}-${os === 'darwin' ? 'macos' : os}-${cpu}`

  // The sidecar and the license files only exist after this build, so they are added here and not in
  // tauri.conf.json, which `tauri dev` uses as well.
  const config = {
    bundle: {
      externalBin: ['binaries/colwerk-server'],
      resources: { '../LICENSE': 'LICENSE', '../.output/THIRD_PARTY_LICENSES.txt': 'THIRD_PARTY_LICENSES.txt' },
    },
  }
  // With CI=true, tauri-bundler skips the Finder AppleScript that lays out the DMG window, which fails on macOS 27
  // ("Can't set statusbar visible", -10006). The DMG works the same, only without the custom window layout.
  if (os === 'darwin') process.env.CI = 'true'
  // Cargo builds the shell exactly from Cargo.lock.
  await exec([
    process.execPath,
    '--bun',
    'tauri',
    'build',
    '--config',
    JSON.stringify(config),
    ...extraArgs,
    '--',
    '--locked',
  ])

  // Packages: the installer of the platform.
  const release = resolve('src-tauri/target/release')
  const bundle = join(release, 'bundle')
  const outputs: [string, string][] =
    os === 'darwin' ? [['dmg', '.dmg']] : windows ? [['nsis', '-setup.exe']] : [['deb', '.deb']]
  for (const [dir, ext] of outputs) {
    const file = (await readdir(join(bundle, dir))).find((f) => f.endsWith(ext))!
    await rename(join(bundle, dir, file), resolve(`dist/${name}${ext}`))
  }
  // Update packages for tauri-plugin-updater: the Windows installer, and on macOS the app as `.app.tar.gz`, packed
  // like tauri-bundler does (the `.app` folder at the top, symlinks kept). The build has no signing key: the release
  // workflow signs them afterwards with `tauri signer sign` (`.sig`, collected into `latest.json` by
  // scripts/update-manifest.ts).
  if (os === 'darwin') {
    const app = (await readdir(join(bundle, 'macos'))).find((f) => f.endsWith('.app'))!
    await exec([
      'tar',
      '--no-mac-metadata',
      '-czf',
      resolve(`dist/${name}.app.tar.gz`),
      '-C',
      join(bundle, 'macos'),
      app,
    ])
  }
}
