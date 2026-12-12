import assert from 'node:assert/strict';

const origin = new URL(process.argv[2]);
const request = (path, options) => fetch(new URL(path, origin), options);

const landing = await request('/');
assert.equal(landing.status, 200);
const html = await landing.text();
const script = html.match(/<script[^>]+src="([^"]+)"/)?.[1];
assert.ok(script, 'The HTML must link to the built client');
const asset = await request(script);
assert.equal(asset.status, 200);
assert.match(asset.headers.get('content-type'), /javascript/);

const deepLink = await request('/recipes/1');
assert.equal(deepLink.status, 200);
assert.equal(await deepLink.text(), html);
const photo = await request('/demo/soup.webp');
assert.equal(photo.status, 200);
assert.match(photo.headers.get('content-type'), /image\/webp/);

const health = await request('/api/v1/health');
assert.equal(health.status, 200);
assert.deepEqual(await health.json(), { ok: true });

const catalog = await request('/api/v1/recipes?limit=1&page=2');
assert.equal(catalog.status, 200);
const page = await catalog.json();
assert.equal(page.page, 2);
assert.equal(page.items.length, 1);
assert.equal(page.total, 13);

const missing = await request('/api/v1/missing');
assert.equal(missing.status, 404);
assert.match(missing.headers.get('content-type'), /application\/json/);
assert.equal((await missing.json()).error.code, 'NOT_FOUND');

const login = await request('/api/v1/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'demo-a@vkusnyashka.test', password: 'demo-password-1' }),
});
assert.equal(login.status, 200);
const cookie = login.headers.get('set-cookie');
assert.match(cookie, /vkusnyashka_session=.*HttpOnly/);
const headers = { Cookie: cookie.split(';', 1)[0] };
try {
  const me = await request('/api/v1/auth/me', { headers });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, 'demo-a@vkusnyashka.test');

  const events = await request('/api/v1/notifications/events', { headers, signal: AbortSignal.timeout(6000) });
  assert.equal(events.status, 200);
  assert.match(events.headers.get('content-type'), /text\/event-stream/);
  const reader = events.body.getReader();
  try {
    const decoder = new TextDecoder();
    let firstEvent = '';
    while (!firstEvent.includes('\n\n')) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      firstEvent += decoder.decode(value, { stream: true });
    }
    assert.match(firstEvent, /event: notifications\ndata: \{/);
  } finally {
    await reader.cancel();
  }

  const form = new FormData();
  form.set('recipe', JSON.stringify({
    title: 'Compose photo check', categoryId: 1, cookingTime: 15, servings: 2,
    ingredients: [{ name: 'pumpkin', quantity: '500 g' }], steps: [{ instruction: 'Prepare the pumpkin' }],
  }));
  const bytes = await photo.arrayBuffer();
  form.set('photo', new Blob([bytes], { type: 'image/webp' }), 'soup.webp');
  const created = await request('/api/v1/recipes', { method: 'POST', headers, body: form });
  assert.equal(created.status, 201);
  const { recipe } = await created.json();
  try {
    const savedPhoto = await request(recipe.imageUrl);
    assert.equal(savedPhoto.status, 200);
    assert.match(savedPhoto.headers.get('content-type'), /image\/webp/);
    assert.deepEqual(await savedPhoto.arrayBuffer(), bytes);
  } finally {
    assert.equal((await request('/api/v1/recipes/' + recipe.id, { method: 'DELETE', headers })).status, 204);
  }
} finally {
  const logout = await request('/api/v1/auth/logout', { method: 'POST', headers });
  assert.equal(logout.status, 200);
}
assert.equal((await request('/api/v1/auth/me', { headers })).status, 401);

if (process.argv.includes('--split')) {
  const backend = await fetch('http://127.0.0.1:3000/');
  assert.equal(backend.status, 404, 'The separate backend serves the API only');
  assert.match(backend.headers.get('content-type'), /application\/json/);
}
console.log('SPA, static assets, API query, JSON 404, session cookies, and photo upload verified through ' + origin.host);
