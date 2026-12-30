# FileManagement Node.js API (Zero-Downtime Parallel API)

This service is a drop-in Node.js (Express + `mssql`) replacement for `PHP-API/`. It runs **in parallel** alongside `PHP-API/` using:

- **The exact same SQL Server database** (`FileManagerDB`, zero schema changes).
- **The exact same uploads folder** (`../PHP-API/uploads` via `UPLOADS_DIR`, zero file migration).
- **Full route compatibility**: every endpoint is registered **both with `.php` and without `.php`** (e.g., `/auth/login.php` and `/auth/login`), so the Angular frontend works with zero code changes during cutover.
- **Full auth/push compatibility**: verifies existing PHP `$2y$` bcrypt password hashes, uses the existing `Users.AuthToken` session tokens, and reads the existing `PushSettings` VAPID PEM key so existing browser push subscriptions keep working.

## Quick Start

1. Copy `.env.example` to `.env` and adjust values if needed (defaults match `PHP-API/config/db.php`).
2. Install dependencies:
   ```powershell
   npm install
   ```
3. Run checks & unit tests:
   ```powershell
   npm run check
   npm test
   ```
4. Start the parallel server on port `889`:
   ```powershell
   npm start
   ```
5. Verify health:
   ```powershell
   Invoke-RestMethod http://localhost:889/health
   ```

## Zero-Downtime Cutover & Instant Rollback

Keep `PHP-API/` running on port `888` while `NODE-API/` runs on port `889`:

1. **Side-by-side verification**: Compare JSON responses from `http://localhost:888/...` and `http://localhost:889/...` against the live DB (both read/write the exact same tables and `PHP-API/uploads`).
2. **Switch traffic**:
   - **Option A (Reverse Proxy — recommended, true zero downtime)**: In IIS (ARR + URL Rewrite) or Nginx, change the upstream target from `http://localhost:888` to `http://localhost:889`. Existing sessions (`AuthToken`), uploaded files, and push subscriptions stay valid immediately.
   - **Option B (Angular config)**: Update `apiUrl` in `file-manager/src/assets/app-config.json` (or `environment.prod.ts`) from `http://localhost:888` to `http://localhost:889`.
3. **Instant rollback**: Point the reverse proxy (or `apiUrl`) back to `http://localhost:888`. Because no DB schema or file paths changed, rollback takes seconds with zero data loss.

### Note on Google Calendar OAuth Redirect URI
When you permanently switch from `PHP-API` (port `888`) to `NODE-API` (port `889`) **without** a reverse proxy, add `http://localhost:889/google-calendar/oauth_callback.php` to Google Cloud Console and update the Redirect URI in Admin → System Configurations. If you use a reverse proxy on the same public origin/port, no OAuth change is needed.

## Running as a Background Process (Windows)

```powershell
npm install -g pm2
pm2 start src/server.js --name filemanager-node-api
pm2 save
```

## Implemented Modules

- `/health` — Readiness check (DB connectivity & uploads path)
- `/auth/*` — `login`, `register`, `users`, `validate_session`, `update_user`, `delete_user`, `change_password`
- `/permissions/*` — `get`, `my_permissions`, `save`
- `/history/*` — `list`, `log`
- `/notifications/*` — `check`, `get_notifications`, `mark_read`, `request_unlock`, `vapid_public_key`, `subscribe`, `subscription_stats`, `send_broadcast`
- `/library/*` — `list`, `upload`, `create_link`, `update`, `delete`, `toggle_pin` (+ static `/uploads/*`)
- `/google-calendar/*` — `admin_config`, `auth_url`, `oauth_callback`, `status`, `preferences`, `sync`, `disconnect`
- `/tasks/*` — `list`, `create`, `update`, `update_status`, `delete`, `sections`, `overdue_config`, `add_comment`, `get_comments`, `attach_file`, `get_attachments`, `remove_attachment`, `get_subtasks`, `user_task_stats`, `hierarchy_tasks_list`
- `/files/*` — `list`, `upload`, `download`, `download_folder`, `breadcrumbs`, `search`, `rename`, `move`, `delete`, `restore`, `delete_permanent`, `get_share_details`, `get_versions`, `lock`, `restore_version`, `save_content`, `share`, `storage`, `toggle_star`, `unlock`, `unshare`
- `/masters/*` — `country`, `state`, `district`, `taluka`, `village`, `channel`, `followup`, `scope-of-work`, `client`, `invoice`, `application`
