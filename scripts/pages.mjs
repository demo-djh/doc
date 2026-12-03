import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { parseManifest } from '../src/config.ts'

const output = new URL('../dist/', import.meta.url)
const index = await readFile(new URL('index.html', output), 'utf8')
const manifest = parseManifest(JSON.parse(await readFile(new URL('config/manifest.json', output), 'utf8')))

await Promise.all([
  ...[...manifest.docs.keys()].map(async (id) => {
    const directory = new URL(encodeURIComponent(id) + '/', output)
    await mkdir(directory, { recursive: false })
    await writeFile(new URL('index.html', directory), index)
  }),
  ...['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((folder) => cp(
    new URL('../node_modules/pdfjs-dist/' + folder + '/', import.meta.url),
    new URL('pdfjs/' + folder + '/', output),
    { recursive: true, filter: (source) => !basename(source).startsWith('._') },
  )),
  cp(new URL('../node_modules/pdfjs-dist/LICENSE', import.meta.url), new URL('pdfjs/LICENSE', output)),
  writeFile(new URL('404.html', output), index),
])
