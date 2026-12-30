const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const { ensureDirSync, formatDateTime } = require('../utils/helpers');

function sendTaskAssignment(toEmail, taskTitle, assignerName, taskId) {
  try {
    ensureDirSync(env.logDir);
    const logFile = path.join(env.logDir, 'debug_mail.log');
    const subject = `New Task Assigned: ${taskTitle}`;
    const body = `
        <html>
        <head>
          <title>New Task Assignment</title>
        </head>
        <body>
          <h2>You have a new task!</h2>
          <p><strong>${assignerName}</strong> has assigned you a new task:</p>
          <h3>${taskTitle}</h3>
          <p>Click <a href='http://localhost:4200/tasks'>here</a> to view details.</p>
        </body>
        </html>
    `;
    const entry =
      `--------------------------------------------------\n` +
      `DATE: ${formatDateTime(new Date())}\n` +
      `TO: ${toEmail}\n` +
      `SUBJECT: ${subject}\n` +
      `TASK_ID: ${taskId}\n` +
      `BODY: ${body}\n`;
    fs.appendFileSync(logFile, entry, 'utf8');
    return true;
  } catch (err) {
    console.error('[Mailer error]', err.message);
    return false;
  }
}

module.exports = {
  sendTaskAssignment
};
