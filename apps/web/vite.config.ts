import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const lib = fileURLToPath(new URL('../../packages/antics/src', import.meta.url))

/** Catalogue imports retain search fields but leave page-only documentation in lazy chunks. */
const catalog: Plugin = {
  name: 'component-catalog',
  enforce: 'post',
  transform(code, id) {
    if (!/\/components\/[^/]+\/meta\.ts\?/.test(id) || !new URLSearchParams(id.slice(id.indexOf('?') + 1)).has('catalog')) return
    // Vite has already removed TypeScript here. Work on syntax nodes so strings,
    // templates and nested prop definitions cannot confuse the projection.
    interface Node {
      type: string
      start: number
      end: number
      body?: Node[]
      declaration?: Node
      declarations?: Node[]
      id?: Node
      name?: string
      init?: Node
      properties?: Node[]
      key?: { name?: string; value?: unknown }
      value?: Node
      computed?: boolean
      shorthand?: boolean
      method?: boolean
      kind?: string
    }
    const ast = this.parse(code) as unknown as Node
    const statements = ast.body ?? []
    const statement = statements.find((node) =>
      node.type === 'ExportNamedDeclaration' &&
      node.declaration?.type === 'VariableDeclaration' &&
      node.declaration.declarations?.some((entry) => entry.id?.name === 'meta'))
    const declaration = statement?.declaration
    const entries = declaration?.declarations ?? []
    const meta = entries.find((entry) => entry.id?.name === 'meta')?.init
    if (!statement || !declaration || !meta) return

    // Remove literals only from a direct, terminal object export with ordinary
    // explicit properties. Shared objects, helpers, spreads and conditional
    // initializers retain their original evaluation; no binding analysis is
    // needed to preserve values used by catalogue titles and search.
    const omitted = new Set(['props', 'usage', 'tryIt', 'reducedMotion'])
    const direct = statements[statements.length - 1] === statement &&
      entries.length === 1 && meta.type === 'ObjectExpression' &&
      (meta.properties ?? []).every((property) =>
        property.type === 'Property' && property.kind === 'init' &&
        !property.computed && !property.shorthand && !property.method &&
        typeof (property.key?.name ?? property.key?.value) === 'string')
    let transformed = code
    if (direct) {
      const literals = (meta.properties ?? []).filter((property) =>
        omitted.has(String(property.key?.name ?? property.key?.value)) &&
        property.value?.type === 'Literal')
      for (const property of literals.sort((a, b) => b.value!.start - a.value!.start)) {
        const value = property.value!
        const empty = (property.key?.name ?? property.key?.value) === 'props' ? '[]' : "''"
        transformed = transformed.slice(0, value.start) + empty + transformed.slice(value.end)
      }
    }

    // Keep the original local meta and every subsequent statement intact.
    // Snapshot only the exported value after initialization, so helpers,
    // getters, sibling initializers and later assignments see the full docs.
    function bindingNames(pattern: Node): string[] {
      if (pattern.type === 'Identifier' && pattern.name) return [pattern.name]
      return Object.entries(pattern).flatMap(([key, value]) => {
        if (key === 'key' || key === 'right') return []
        if (Array.isArray(value)) {
          return value.flatMap((child) => child && typeof child === 'object' && 'type' in child ? bindingNames(child as Node) : [])
        }
        return value && typeof value === 'object' && 'type' in value ? bindingNames(value as Node) : []
      })
    }
    const siblings = entries.flatMap((entry) => entry.id ? bindingNames(entry.id) : [])
      .filter((name) => name !== 'meta')
    let snapshot = '__componentCatalog'
    while (code.includes(snapshot)) snapshot += '_'
    // Literal replacements occur after the export prefix, whose offsets remain
    // valid even when documentation strings become shorter.
    transformed = transformed.slice(0, statement.start) + transformed.slice(declaration.start)
    return {
      code: transformed + `\nconst ${snapshot} = { ...meta, props: [], usage: '', tryIt: '', reducedMotion: '' };\nexport { ${snapshot} as meta${siblings.length ? `, ${siblings.join(', ')}` : ''} };\n`,
      map: null,
    }
  },
}

/** Demos import their component as usual; on the site that import can also be steered by the Customise panel. */
const tweakableDemos = {
  name: 'tweakable-demos',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\/components\/[^/]+\/demo\.tsx$/.test(id.split('?')[0])) return
    let name = ''
    const out = code.replace(/import \{ (\w+)(.*?) \} from '\.\/index'/, (_, n: string, rest: string) => {
      name = n
      return `import { ${n} as ${n}Base${rest} } from './index'`
    })
    if (!name) return
    const tweak = JSON.stringify(fileURLToPath(new URL('./src/tweak.tsx', import.meta.url)))
    return { code: `${out}\nimport { tweakable } from ${tweak}\nconst ${name} = tweakable(${name}Base)\n`, map: null }
  },
}

/** On Vercel the files in api/ are functions. This runs the same files during development. */
const api: Plugin = {
  name: 'api',
  configureServer(server) {
    server.middlewares.use('/api', async (req, res, next) => {
      const name = /^\/([a-z]+)(\?|$)/.exec(req.url ?? '')?.[1]
      if (!name) return next()
      try {
        const handler = (await server.ssrLoadModule(`/api/${name}.ts`))[req.method ?? 'GET']
        let body = ''
        for await (const part of req) body += part
        const out: Response = await handler(new Request(`http://localhost${req.originalUrl}`, { method: req.method, headers: req.headers as Record<string, string>, body: body || undefined }))
        res.writeHead(out.status, Object.fromEntries(out.headers)).end(await out.text())
      } catch (e) {
        next(e)
      }
    })
  },
}

// The site runs straight off the library source, so a new component shows up
// as soon as its folder exists.
export default defineConfig({
  plugins: [tweakableDemos, react(), api, catalog],
  resolve: {
    alias: [
      { find: /^antics-ui$/, replacement: `${lib}/index.ts` },
      { find: /^antics-ui\/core$/, replacement: `${lib}/core/index.ts` },
      { find: /^antics-ui\/(.+)$/, replacement: `${lib}/components/$1/index.tsx` },
    ],
  },
  server: { fs: { allow: ['../..'] } },
})
