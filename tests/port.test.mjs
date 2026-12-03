import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const gameRoot = path.resolve(process.env.TOUCHLINE_GAME_SOURCE ?? path.join(root, '../touchline'));
const source = path.join(gameRoot, 'dist');
const hash = content => createHash('sha256').update(content).digest('hex');
const readJSON = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const manifest = await readJSON(path.join(root, 'SOURCE-PROVENANCE.json'));
const moduleNames = async directory => (await fs.readdir(directory)).filter(name => /\.(js|mjs)$/.test(name)).sort();

async function relativeFiles(directory, prefix = '') {
  const files = [];
  for (const entry of await fs.readdir(directory, {withFileTypes: true})) {
    const name = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...await relativeFiles(path.join(directory, entry.name), name));
    else if (entry.isFile()) files.push(name);
  }
  return files.sort();
}

test('the repository contains the versioned game modules, binary assets and license notices', async () => {
  const pkg = await readJSON(path.join(root, 'package.json'));
  assert.equal(manifest.gameVersion, pkg.version);
  assert.deepEqual(await moduleNames(path.join(root, 'src/game')), Object.keys(manifest.files).sort());
  for (const [name, checksum] of Object.entries(manifest.files)) {
    const content = await fs.readFile(path.join(root, 'src/game', name));
    assert.equal(hash(content), checksum, name);
    assert.doesNotMatch(content.toString('utf8'), /from ['"]\.\/vendor\//, name);
  }
  assert.deepEqual(await relativeFiles(path.join(root, 'public/assets')), Object.keys(manifest.assets).sort());
  for (const [name, asset] of Object.entries(manifest.assets)) {
    const bytes = await fs.readFile(path.join(root, 'public/assets', name));
    assert.equal(bytes.length, asset.bytes, name);
    assert.equal(hash(bytes), asset.sha256, name);
  }
  const notices = await relativeFiles(path.join(root, 'licenses'));
  for (const name of manifest.licenses) {
    assert.ok(notices.includes(name), name);
    assert.ok((await fs.readFile(path.join(root, 'licenses', name), 'utf8')).trim(), name);
  }
});

test('the outfit loader uses npm Three.js addons and ships every referenced model', async () => {
  const loader = await fs.readFile(path.join(root, 'src/game/referee-outfit-assets.mjs'), 'utf8');
  assert.match(loader, /from 'three\/addons\/loaders\/GLTFLoader\.js'/);
  assert.match(loader, /from 'three\/addons\/utils\/SkeletonUtils\.js'/);
  const models = [...loader.matchAll(/url:'\.\/assets\/([^']+\.glb)'/g)].map(match => match[1]).sort();
  assert.ok(models.length > 0);
  assert.deepEqual(models, Object.keys(manifest.assets).filter(name => name.endsWith('.glb')).sort());
});

test('the React wrapper provides the controls and self-contained game theme', async () => {
  const app = await fs.readFile(path.join(root, 'src/game/app.js'), 'utf8');
  const markup = await fs.readFile(path.join(root, 'src/game/markup.html'), 'utf8');
  for (const match of app.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok((markup + app).includes('id="' + match[1] + '"'), match[1]);
  }
  const css = await fs.readFile(path.join(root, 'src/game/style.css'), 'utf8');
  assert.doesNotMatch(markup, /<script/);
  assert.doesNotMatch(css, /@import/);
});

test('the packaged gameplay, assets and interface match the local game before porting', async t => {
  let gamePackage;
  try {
    gamePackage = await readJSON(path.join(gameRoot, 'package.json'));
  } catch (error) {
    if (error.code !== 'ENOENT' || process.env.TOUCHLINE_GAME_SOURCE) throw error;
    t.skip('Canonical game sources are required for this comparison.');
    return;
  }

  assert.equal(manifest.gameVersion, gamePackage.version);
  assert.deepEqual(Object.keys(manifest.files).sort(), await moduleNames(source));
  for (const name of Object.keys(manifest.files)) {
    const canonical = (await fs.readFile(path.join(source, name), 'utf8'))
      .replaceAll("from './vendor/three.module.js'", "from 'three'")
      .replaceAll("from './vendor/GLTFLoader.js'", "from 'three/addons/loaders/GLTFLoader.js'")
      .replaceAll("from './vendor/SkeletonUtils.js'", "from 'three/addons/utils/SkeletonUtils.js'");
    assert.equal(await fs.readFile(path.join(root, 'src/game', name), 'utf8'), canonical, name);
  }
  assert.deepEqual(Object.keys(manifest.assets).sort(), await relativeFiles(path.join(source, 'assets')));
  for (const name of Object.keys(manifest.assets)) {
    const bytes = await fs.readFile(path.join(root, 'public/assets', name));
    assert.deepEqual(bytes, await fs.readFile(path.join(source, 'assets', name)), name);
  }

  const markup = await fs.readFile(path.join(root, 'src/game/markup.html'), 'utf8');
  const html = await fs.readFile(path.join(source, 'index.html'), 'utf8');
  const canonicalMarkup = html.match(/<body\b[^>]*>([\s\S]*?)<script type="module" src="\.\/app\.js"><\/script>\s*<\/body>/)?.[1];
  assert.equal(markup, canonicalMarkup, 'complete mounted markup matches canonical source');
  const css = await fs.readFile(path.join(root, 'src/game/style.css'), 'utf8');
  assert.equal(css, await fs.readFile(path.join(source, 'style.css'), 'utf8'), 'the complete game theme is retained');
  const wrapper = await fs.readFile(path.join(root, 'index.html'), 'utf8');
  for (const pattern of [/<body\b[^>]*>/, /<meta name="theme-color"[^>]*>/, /<link rel="icon"[^>]*>/]) {
    assert.equal(wrapper.match(pattern)?.[0], html.match(pattern)?.[0]);
  }
});

