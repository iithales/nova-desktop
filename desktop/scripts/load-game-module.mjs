import fs from 'node:fs'
import ts from 'typescript'
const modules = new Map()
export function moduleURL(name) {
  if (modules.has(name)) return modules.get(name)
  const source = ts.transpile(fs.readFileSync(new URL(`../src/game/${name}.ts`, import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }).replace(/from ['"]([^'"]+)['"]/g, (_, path) => `from '${path.startsWith('./') ? moduleURL(path.slice(2)) : import.meta.resolve(path)}'`)
  const url = 'data:text/javascript;base64,' + Buffer.from(source).toString('base64'); modules.set(name, url); return url
}
