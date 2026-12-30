const sql = require('mssql');
const env = require('./env');

let poolPromise = null;

async function getPool() {
  if (!poolPromise) {
    const pool = new sql.ConnectionPool(env.db);
    pool.on('error', (err) => {
      console.error('[DB Pool Error]', err.message);
    });
    poolPromise = pool.connect().catch((err) => {
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

/**
 * Replaces `?` positional placeholders with `@p0`, `@p1`, ... while ignoring `?`
 * inside single-quoted SQL string literals or comments.
 */
function convertPlaceholders(queryText) {
  let out = '';
  let paramIdx = 0;
  let inSingleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < queryText.length; i++) {
    const ch = queryText[i];
    const next = queryText[i + 1];

    if (inLineComment) {
      out += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingleQuote) {
      out += ch;
      if (ch === "'") {
        if (next === "'") {
          out += "'";
          i++;
        } else {
          inSingleQuote = false;
        }
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      out += '--';
      i++;
      inLineComment = true;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '/*';
      i++;
      inBlockComment = true;
      continue;
    }
    if (ch === "'") {
      out += ch;
      inSingleQuote = true;
      continue;
    }
    if (ch === '?') {
      out += `@p${paramIdx++}`;
      continue;
    }
    out += ch;
  }

  return out;
}

function bindParams(request, params = []) {
  for (let i = 0; i < params.length; i++) {
    const raw = params[i];
    if (raw === undefined || raw === null) {
      request.input(`p${i}`, null);
    } else if (typeof raw === 'boolean') {
      request.input(`p${i}`, sql.Bit, raw ? 1 : 0);
    } else if (raw instanceof Date) {
      request.input(`p${i}`, sql.DateTime2, raw);
    } else {
      request.input(`p${i}`, raw);
    }
  }
}

async function query(queryText, params = [], txOrPool = null) {
  const executor = txOrPool || (await getPool());
  const request = txOrPool ? new sql.Request(txOrPool) : executor.request();
  const converted = convertPlaceholders(queryText);
  bindParams(request, params);
  return request.query(converted);
}

async function withTransaction(fn) {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const result = await fn(tx);
    await tx.commit();
    return result;
  } catch (err) {
    try {
      await tx.rollback();
    } catch (_) {
      // ignore rollback errors after failed tx
    }
    throw err;
  }
}

async function ping() {
  const res = await query('SELECT 1 AS ok');
  return res.recordset && res.recordset.length > 0 && res.recordset[0].ok === 1;
}

async function closePool() {
  if (poolPromise) {
    const pool = await poolPromise.catch(() => null);
    poolPromise = null;
    if (pool) {
      await pool.close().catch(() => {});
    }
  }
}

function formatSqlError(err) {
  if (!err) return [];
  if (Array.isArray(err.precedingErrors) && err.precedingErrors.length > 0) {
    return err.precedingErrors.map((e) => ({
      code: e.number,
      message: e.message
    }));
  }
  return [
    {
      code: err.number || err.code || 500,
      message: err.message || String(err)
    }
  ];
}

function isConstraintViolation(err) {
  if (!err) return false;
  if (err.number === 547) return true;
  if (Array.isArray(err.precedingErrors)) {
    return err.precedingErrors.some((e) => e.number === 547);
  }
  return false;
}

module.exports = {
  sql,
  getPool,
  query,
  withTransaction,
  ping,
  closePool,
  convertPlaceholders,
  formatSqlError,
  isConstraintViolation
};
