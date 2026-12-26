const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, readdir, rm } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { isMetadataUrl, parseCourseware, savePdf } = require('../courseware.cjs');

const body = overrides => JSON.stringify({
  filename: 'lecture.pptx',
  pdf: 'https://s3.cldisk.com/lecture.pdf',
  status: 'success',
  ...overrides,
});

test('matches the exact flag on trusted HTTPS hosts', () => {
  assert.equal(isMetadataUrl('https://mooc.chaoxing.com/test?flag=normal'), true);
  assert.equal(isMetadataUrl('https://chaoxing.com.evil.test/test?flag=normal'), false);
  assert.equal(isMetadataUrl('https://mooc.chaoxing.com/test?other=flag%3Dnormal'), false);
});

test('accepts presentations, normalizes filenames and deduplicates signed URLs', () => {
  const first = parseCourseware(body({ filename: '../lecture.PPTX' }));
  assert.equal(first.name, '_lecture.pdf');
  const second = parseCourseware(body({ pdf: first.url + '?token=synthetic' }));
  assert.equal(first.key, second.key);
  assert.equal(parseCourseware(body({ filename: 'CON.ppt' })).name, '_CON.pdf');
  assert.equal(parseCourseware(body({ filename: 'lecture.docx' })), null);
  assert.equal(parseCourseware(body({ pdf: 'https://cldisk.com.evil.test/lecture.pdf' })), null);
});

test('saves multiple PDFs, preserves existing names and removes failed partial files', async () => {
  const scratch = path.join(__dirname, '..', '.tmp');
  await mkdir(scratch, { recursive: true });
  const directory = await mkdtemp(path.join(scratch, 'unit-'));
  const item = parseCourseware(body());
  try {
    const fetch = async () => new Response('%PDF-1.7\nfixture');
    assert.equal(await savePdf(fetch, directory, item), 'lecture.pdf');
    assert.equal(await savePdf(fetch, directory, item), 'lecture (2).pdf');
    await assert.rejects(savePdf(async () => new Response('<html>'), directory, item));
    assert.equal(await readFile(path.join(directory, item.name), 'utf8'), '%PDF-1.7\nfixture');
    assert.deepEqual((await readdir(directory)).sort(), ['lecture (2).pdf', 'lecture.pdf']);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
