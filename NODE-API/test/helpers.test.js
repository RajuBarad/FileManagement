const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const bcrypt = require('bcryptjs');

const env = require('../src/config/env');
const { convertPlaceholders } = require('../src/config/db');
const {
  formatDate,
  formatDateTime,
  verifyPassword,
  hashPassword,
  resolveUploadPath
} = require('../src/utils/helpers');
const { normalizeParentUserId, buildUserHierarchyTree } = require('../src/utils/userHelpers');
const { privatePemToVapidPrivateKey } = require('../src/services/webpush');
const {
  gcalFormatAllDayEventDates,
  gcalExtractDueDateFromEvent,
  gcalComputeSyncHash,
  gcalIsCompletedStatusValue,
  gcalBuildEventPayload
} = require('../src/services/googleCalendar');

test('convertPlaceholders replaces ? outside strings and comments', () => {
  const sql =
    "SELECT * FROM Tasks WHERE Title = '?' AND Id = ? -- ignore ?\n AND Note = 'it''s ?' AND Status = ?";
  const out = convertPlaceholders(sql);
  assert.equal(
    out,
    "SELECT * FROM Tasks WHERE Title = '?' AND Id = @p0 -- ignore ?\n AND Note = 'it''s ?' AND Status = @p1"
  );
});

test('verifyPassword supports PHP $2y$ bcrypt hashes and Node hashes', async () => {
  const nodeHash = await hashPassword('secret123');
  assert.equal(await verifyPassword('secret123', nodeHash), true);
  assert.equal(await verifyPassword('wrong', nodeHash), false);

  const phpStyleHash = '$2y$' + bcrypt.hashSync('phpPass!', 10).slice(4);
  assert.equal(await verifyPassword('phpPass!', phpStyleHash), true);
  assert.equal(await verifyPassword('nope', phpStyleHash), false);
});

test('formatDate and formatDateTime use local components without UTC shift', () => {
  const d = new Date(2026, 11, 16, 0, 0, 0); // Dec 16 2026 local midnight
  assert.equal(formatDate(d), '2026-12-16');
  assert.equal(formatDateTime(d), '2026-12-16 00:00:00');
  assert.equal(formatDate('2026-12-16T00:00:00'), '2026-12-16');
  assert.equal(formatDate(null), null);
});

test('resolveUploadPath handles PHP and library relative paths and blocks traversal', () => {
  const base = path.resolve(env.uploadsDir);
  assert.equal(
    resolveUploadPath('../uploads/1234_doc.pdf'),
    path.join(base, '1234_doc.pdf')
  );
  assert.equal(
    resolveUploadPath('uploads/library/abc_guide.pdf'),
    path.join(base, 'library', 'abc_guide.pdf')
  );
  assert.equal(
    resolveUploadPath('../uploads/versions/id_v1_doc.pdf'),
    path.join(base, 'versions', 'id_v1_doc.pdf')
  );
  assert.equal(resolveUploadPath('../../secret.txt'), null);
  assert.equal(resolveUploadPath('../uploads/../../secret.txt'), null);
});

test('buildUserHierarchyTree orders tree depth-first and handles cycles', () => {
  const tree = buildUserHierarchyTree([
    { id: '3', name: 'Charlie', parentUserId: '2' },
    { id: '1', name: 'Alice', parentUserId: null },
    { id: '2', name: 'Bob', parentUserId: '1' },
    { id: '4', name: 'CycleA', parentUserId: '5' },
    { id: '5', name: 'CycleB', parentUserId: '4' }
  ]);
  assert.deepEqual(
    tree.map((u) => [u.id, u.level, u.hasChildren]),
    [
      ['1', 0, true],
      ['2', 1, true],
      ['3', 2, false],
      ['4', 0, true],
      ['5', 1, true]
    ]
  );
  assert.equal(normalizeParentUserId('null'), null);
  assert.equal(normalizeParentUserId(''), null);
  assert.equal(normalizeParentUserId(' 12 '), '12');
});

test('privatePemToVapidPrivateKey converts EC P-256 PEM into raw 32-byte scalar', () => {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const d = privatePemToVapidPrivateKey(pem);
  const raw = Buffer.from(d, 'base64url');
  assert.equal(raw.length, 32);
});

test('Google Calendar helpers compute all-day dates, hashes, and payloads', () => {
  assert.deepEqual(gcalFormatAllDayEventDates('2026-12-31'), {
    startDate: '2026-12-31',
    endDate: '2027-01-01'
  });
  assert.equal(gcalExtractDueDateFromEvent({ start: { date: '2026-12-16' } }), '2026-12-16');
  assert.equal(
    gcalComputeSyncHash('Task A', 'line1\r\nline2', '2026-12-16', 'HIGH'),
    gcalComputeSyncHash('Task A', 'line1\nline2', '2026-12-16', 'High')
  );
  assert.equal(gcalIsCompletedStatusValue('Done'), true);
  assert.equal(gcalIsCompletedStatusValue('custom-done', ['custom-done']), true);
  assert.equal(gcalIsCompletedStatusValue('In Progress'), false);

  const payload = gcalBuildEventPayload({
    Id: 'abc-123',
    Title: 'Filing',
    Description: 'Due soon',
    DueDate: '2026-12-16',
    Priority: 'High'
  });
  assert.deepEqual(payload.start, { date: '2026-12-16' });
  assert.deepEqual(payload.end, { date: '2026-12-17' });
  assert.equal(payload.colorId, '11');
  assert.equal(payload.extendedProperties.private.appTaskId, 'abc-123');
});
