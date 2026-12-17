import { Hono } from 'hono';
import { body, createToken, hashPassword, needsRehash, requireUser, roleEnum, USER_COLS, userOut, verifyPassword } from '../auth';
import { db, HttpError } from '../db';
import type { AppEnv, Role, UserRow } from '../types';

const ROLES: Role[] = ['admin', 'factory_owner', 'operator', 'viewer'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const redirectFor = (role: Role) => (role === 'admin' ? '/admin' : '/dashboard');

function checkEmail(v: unknown): string {
  if (typeof v !== 'string' || !EMAIL.test(v.trim())) throw new HttpError(422, 'value is not a valid email address');
  return v.trim();
}

const app = new Hono<AppEnv>();

app.post('/login', async (c) => {
  const b = await body<{ email?: string; password?: string }>(c);
  const email = checkEmail(b.email);
  if (typeof b.password !== 'string') throw new HttpError(422, 'password is required');
  const sql = db(c.env);
  const user = await sql.one<UserRow & { hashed_password: string }>(
    `SELECT ${USER_COLS}, hashed_password FROM users WHERE email = $1`, [email]);
  if (!user || !(await verifyPassword(b.password, user.hashed_password))) {
    throw new HttpError(401, 'Incorrect email or password');
  }
  if (!user.is_active) throw new HttpError(403, 'User account is disabled');
  if (needsRehash(user.hashed_password)) {
    // upgrade old bcrypt hashes to PBKDF2 (cheap to verify on Workers) without delaying the response
    const pw = b.password;
    c.executionCtx.waitUntil(hashPassword(pw).then((h) => sql.q(`UPDATE users SET hashed_password = $1 WHERE id = $2`, [h, user.id])));
  }
  return c.json({
    access_token: await createToken(c.env, user), token_type: 'bearer',
    user: userOut(user), redirect_url: redirectFor(user.role),
  });
});

app.post('/signup', async (c) => {
  const b = await body<{ email?: string; password?: string; full_name?: string }>(c);
  const email = checkEmail(b.email);
  if (typeof b.password !== 'string' || !b.password) throw new HttpError(422, 'password is required');
  if (typeof b.full_name !== 'string' || !b.full_name.trim()) throw new HttpError(422, 'full_name is required');
  const sql = db(c.env);
  if (await sql.one(`SELECT id FROM users WHERE email = $1`, [email])) throw new HttpError(400, 'User with this email already exists');
  const u = await sql.one<UserRow>(
    `INSERT INTO users (email, hashed_password, full_name, role, factory_id, is_active, created_at)
     VALUES ($1, $2, $3, 'VIEWER', NULL, true, now()) RETURNING ${USER_COLS}`,
    [email, await hashPassword(b.password), b.full_name.trim()]);
  return c.json(userOut(u!));
});

app.use('/me', requireUser);
app.get('/me', (c) => c.json(userOut(c.var.user)));

app.use('/register', requireUser);
app.post('/register', async (c) => {
  const me = c.var.user;
  if (me.role !== 'admin') throw new HttpError(403, 'Only admins can register new users');
  const b = await body<{ email?: string; password?: string; full_name?: string; role?: Role; factory_id?: number | null }>(c);
  const email = checkEmail(b.email);
  if (typeof b.password !== 'string' || !b.password) throw new HttpError(422, 'password is required');
  if (typeof b.full_name !== 'string' || !b.full_name.trim()) throw new HttpError(422, 'full_name is required');
  const role: Role = b.role ?? 'viewer';
  if (!ROLES.includes(role)) throw new HttpError(422, 'role must be admin, factory_owner, operator or viewer');
  const sql = db(c.env);
  if (await sql.one(`SELECT id FROM users WHERE email = $1`, [email])) throw new HttpError(400, 'User with this email already exists');
  if (b.factory_id && !(await sql.one(`SELECT id FROM factories WHERE id = $1`, [b.factory_id]))) throw new HttpError(400, 'Factory not found');
  const u = await sql.one<UserRow>(
    `INSERT INTO users (email, hashed_password, full_name, role, factory_id, is_active, created_at)
     VALUES ($1, $2, $3, $4::userrole, $5, true, now()) RETURNING ${USER_COLS}`,
    [email, await hashPassword(b.password), b.full_name.trim(), roleEnum(role), b.factory_id || null]);
  return c.json(userOut(u!));
});

app.use('/users', requireUser);
app.use('/users/*', requireUser);
app.get('/users', async (c) => {
  if (c.var.user.role !== 'admin') throw new HttpError(403, 'Only admins can list users');
  const rows = await db(c.env).q<UserRow>(`SELECT ${USER_COLS} FROM users ORDER BY id`);
  return c.json(rows.map(userOut));
});

app.put('/users/:id/role', async (c) => {
  if (c.var.user.role !== 'admin') throw new HttpError(403, 'Only admins can update user roles');
  const role = c.req.query('role') as Role;
  if (!ROLES.includes(role)) throw new HttpError(422, 'role must be admin, factory_owner, operator or viewer');
  const u = await db(c.env).one<UserRow>(
    `UPDATE users SET role = $1::userrole, updated_at = now() WHERE id = $2 RETURNING ${USER_COLS}`,
    [roleEnum(role), Number(c.req.param('id'))]);
  if (!u) throw new HttpError(404, 'User not found');
  return c.json(userOut(u));
});

export default app;
