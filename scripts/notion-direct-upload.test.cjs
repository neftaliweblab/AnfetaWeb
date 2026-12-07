const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..').replace(/\\/g, '/');
const ts = require(path.join(root, 'node_modules/typescript'));
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (name, parent, ...rest) {
  if (name.startsWith('@/')) name = path.join(root, 'src', name.slice(2));
  return origResolve.call(this, name, parent, ...rest);
};
for (const ext of ['.ts', '.tsx']) {
  Module._extensions[ext] = (mod, file) =>
    mod._compile(
      ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText,
      file
    );
}

process.env.SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || 'test-secret-key-for-notion-upload-receipts';

const {
  NOTION_DIRECT_UPLOAD_MAX_BYTES,
  NOTION_SINGLE_PART_MAX_BYTES,
  NOTION_MULTIPART_CHUNK_BYTES,
  computeNotionUploadPlan,
  normalizeUploadContentType,
} = require(root + '/src/lib/notionDirectUpload.ts');
const {
  sealNotionUploadReceipt,
  verifyNotionUploadReceipt,
} = require(root + '/src/services/notionDirectUploadServer.ts');
const { notionFileBlocks } = require(root + '/src/services/notionMutations.ts');
const { uploadMetadata } = require(root + '/src/lib/browserDropboxUpload.ts');

test('notionDirectUpload: planeación single_part vs multi_part cumple regla Notion 5–20 MiB', () => {
  const small = computeNotionUploadPlan(3 * 1024 * 1024);
  assert.equal(small.mode, 'single_part');
  assert.equal(small.numberOfParts, 1);

  const exact6 = computeNotionUploadPlan(NOTION_SINGLE_PART_MAX_BYTES);
  assert.equal(exact6.mode, 'single_part');
  assert.equal(exact6.numberOfParts, 1);

  // 8 MB -> 2 partes (6 MiB + 2 MiB): parte 1 >= 5 MiB y <= 20 MiB
  const med8 = computeNotionUploadPlan(8 * 1024 * 1024);
  assert.equal(med8.mode, 'multi_part');
  assert.equal(med8.numberOfParts, 2);
  assert.ok(med8.chunkBytes >= 5 * 1024 * 1024 && med8.chunkBytes <= 20 * 1024 * 1024);

  // 50 MB -> 9 partes de 6 MiB (8 partes de 6 MiB + 1 parte final de 2 MiB)
  const big50 = computeNotionUploadPlan(50 * 1024 * 1024);
  assert.equal(big50.mode, 'multi_part');
  assert.equal(big50.numberOfParts, Math.ceil((50 * 1024 * 1024) / NOTION_MULTIPART_CHUNK_BYTES));

  // 128 MB aceptado; 128 MB + 1 rechazado
  const max128 = computeNotionUploadPlan(NOTION_DIRECT_UPLOAD_MAX_BYTES);
  assert.equal(max128.mode, 'multi_part');
  assert.throws(() => computeNotionUploadPlan(NOTION_DIRECT_UPLOAD_MAX_BYTES + 1), /supera el máximo/i);
  assert.throws(() => computeNotionUploadPlan(0), /vacío/i);

  assert.equal(normalizeUploadContentType('video/mp4; codecs="avc1"', 'demo.mp4'), 'video/mp4');
  assert.equal(normalizeUploadContentType('application/octet-stream', 'demo.mp4'), 'video/mp4');
  assert.equal(normalizeUploadContentType('', 'clip.webm'), 'video/webm');
});

test('notionDirectUploadServer: firma HMAC de recibo y rechazo por manipulación o usuario distinto', () => {
  const id = '42fabd7d-91b7-815d-ab2c-00b2fb0816d6';
  const receipt = sealNotionUploadReceipt({
    actor: 'Neftali',
    fileUploadId: id,
    filename: 'video.mp4',
    contentType: 'video/mp4',
    sizeBytes: 8 * 1024 * 1024,
    expires: Date.now() + 60000,
  });
  assert.ok(receipt);

  const verified = verifyNotionUploadReceipt(receipt, { actor: 'Neftali', fileUploadId: id });
  assert.equal(verified.fileUploadId, id);
  assert.equal(verified.sizeBytes, 8 * 1024 * 1024);

  assert.throws(() => verifyNotionUploadReceipt(receipt + 'x', { actor: 'Neftali', fileUploadId: id }), /Firma|inválid/i);
  assert.throws(() => verifyNotionUploadReceipt(receipt, { actor: 'John', fileUploadId: id }), /otra persona/i);
  assert.throws(
    () => verifyNotionUploadReceipt(receipt, { actor: 'Neftali', fileUploadId: '11111111-1111-4111-8111-111111111111' }),
    /no coincide/i
  );

  const expired = sealNotionUploadReceipt({
    actor: 'Neftali',
    fileUploadId: id,
    filename: 'video.mp4',
    contentType: 'video/mp4',
    sizeBytes: 1024,
    expires: Date.now() - 1000,
  });
  assert.throws(() => verifyNotionUploadReceipt(expired, { actor: 'Neftali', fileUploadId: id }), /expiró/i);
});

test('notionFileBlocks y uploadMetadata: adjunta video MP4/WebM/PNG con notionUploadId sin base64', async () => {
  const mp4Id = '42fabd7d-91b7-815d-ab2c-00b2fb0816d6';
  const webmId = '42fabd7d-91b7-815d-ab2c-00b2fb0816d7';
  const pngId = '42fabd7d-91b7-815d-ab2c-00b2fb0816d8';

  const blocks = await notionFileBlocks({ notionToken: 'mock', currentUser: 'Neftali' }, [
    { filename: 'tutorial.mp4', contentType: 'video/mp4', notionUploadId: mp4Id },
    { filename: 'grabacion.webm', contentType: 'video/webm', notionUploadId: webmId },
    { filename: 'captura.png', contentType: 'image/png', notionUploadId: pngId },
  ]);

  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], { object: 'block', type: 'video', video: { type: 'file_upload', file_upload: { id: mp4Id } } });
  assert.deepEqual(blocks[1], { object: 'block', type: 'file', file: { type: 'file_upload', file_upload: { id: webmId } } });
  assert.deepEqual(blocks[2], { object: 'block', type: 'image', image: { type: 'file_upload', file_upload: { id: pngId } } });

  await assert.rejects(
    () => notionFileBlocks({ notionToken: 'mock', currentUser: 'Neftali' }, [{ filename: 'bad.mp4', contentType: 'video/mp4', notionUploadId: 'not-a-uuid' }]),
    /no es válido/i
  );

  // uploadMetadata elimina base64/blob cuando notionUploadId está presente (payload < 1 KB)
  const meta = uploadMetadata({
    mode: 'notion',
    title: 'Demo',
    files: [
      {
        filename: 'video_10mb.mp4',
        sizeBytes: 10 * 1024 * 1024,
        contentType: 'video/mp4',
        base64: 'SHOULD_BE_STRIPPED',
        blob: { size: 10 * 1024 * 1024 },
        notionUploadId: mp4Id,
        notionReceipt: 'signed.token',
      },
    ],
  });
  assert.equal(meta.files[0].base64, undefined);
  assert.equal(meta.files[0].blob, undefined);
  assert.equal(meta.files[0].notionUploadId, mp4Id);
  assert.equal(meta.files[0].notionReceipt, 'signed.token');
});
