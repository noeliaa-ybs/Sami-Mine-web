// SamiMine download site. No dependencies; works on old Android Chrome.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MB = 1024 * 1024;

  const formatSize = (bytes) => bytes >= MB ? `${(bytes / MB).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const formatDate = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('es-PE', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  // ---- Latest stable release (same manifest the Android app uses to update itself) ----
  async function loadRelease() {
    const link = $('download-link');
    const label = $('download-label');
    const meta = $('release-meta');
    const box = link.closest('.download');
    const unavailable = (text) => {
      box.dataset.state = 'unavailable';
      link.setAttribute('aria-disabled', 'true');
      link.removeAttribute('download');
      link.href = '#solicitar-acceso';
      label.textContent = 'Descarga no disponible';
      meta.textContent = text;
    };
    try {
      const response = await fetch('/releases/stable.json', { cache: 'no-store' });
      if (response.status === 404) return unavailable('Todavía no hay una versión publicada. Vuelve a revisar pronto.');
      if (!response.ok) throw new Error(String(response.status));
      const release = await response.json();
      if (!release || typeof release.apk !== 'string' || !/\.apk$/.test(release.apk) || typeof release.versionName !== 'string') throw new Error('manifest');
      const apk = new URL(release.apk, location.href);
      if (apk.origin !== location.origin) throw new Error('origin');
      box.dataset.state = 'ready';
      link.href = apk.pathname;
      link.setAttribute('download', apk.pathname.split('/').pop());
      link.removeAttribute('aria-disabled');
      label.textContent = `Descargar SamiMine ${release.versionName}`;
      const published = formatDate(release.publishedAt);
      meta.textContent = `Versión estable para Android, ${formatSize(Number(release.size) || 0)}${published ? `. Publicada el ${published}.` : '.'}`;

      const notes = Array.isArray(release.notes) ? release.notes.filter((n) => typeof n === 'string' && n.trim()) : [];
      const list = $('notes-list');
      list.replaceChildren(...notes.slice(0, 20).map((text) => Object.assign(document.createElement('li'), { textContent: text })));
      $('novedades-titulo').textContent = `Novedades de la versión ${release.versionName}`;
      $('sha256').textContent = typeof release.sha256 === 'string' ? release.sha256 : '';
      $('novedades').hidden = notes.length === 0 && !release.sha256;
    } catch {
      unavailable('No pudimos consultar la última versión. Revisa tu conexión y recarga la página.');
    }
  }

  // ---- Credential request ----
  const form = $('request-form');
  const status = $('form-status');
  const submit = $('submit');
  const messages = {
    name: 'Escribe tus nombres y apellidos (al menos 3 letras).',
    email: 'Escribe un correo válido, por ejemplo nombre@empresa.pe.',
    documentId: 'Usa solo letras, números o guiones.',
    consent: 'Necesitamos tu autorización para gestionar el acceso.',
  };

  function showError(name, text) {
    const input = form.elements[name];
    const error = $(`${name}-error`);
    if (!error) return;
    error.textContent = text || '';
    error.hidden = !text;
    if (input) {
      input.setAttribute('aria-invalid', text ? 'true' : 'false');
      const describedBy = (input.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && id !== error.id);
      if (text) describedBy.push(error.id);
      if (describedBy.length) input.setAttribute('aria-describedby', describedBy.join(' ')); else input.removeAttribute('aria-describedby');
    }
  }

  function validate() {
    const invalid = [];
    for (const name of ['name', 'email', 'documentId', 'consent']) {
      const input = form.elements[name];
      const ok = name === 'name' ? input.value.trim().length >= 3 && input.checkValidity() : input.checkValidity();
      showError(name, ok ? '' : messages[name]);
      if (!ok) invalid.push(input);
    }
    return invalid;
  }

  for (const name of ['name', 'email', 'documentId']) {
    form.elements[name].addEventListener('blur', (event) => {
      if (event.target.value) validate();
    });
  }
  form.elements.consent.addEventListener('change', () => { if (form.elements.consent.checked) showError('consent', ''); });

  function setStatus(kind, html) {
    status.className = `form-status ${kind}`;
    status.innerHTML = html;
    status.focus();
  }
  const escape = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const invalid = validate();
    if (invalid.length) { invalid[0].focus(); return; }
    const data = new FormData(form);
    const body = {
      reason: data.get('reason'),
      name: data.get('name'), email: data.get('email'), documentId: data.get('documentId'),
      role: data.get('role'), area: data.get('area'), position: data.get('position'),
      message: data.get('message'), website: data.get('website'),
      consent: form.elements.consent.checked,
    };
    submit.disabled = true;
    submit.textContent = 'Enviando solicitud…';
    status.className = 'form-status'; status.textContent = '';
    try {
      const response = await fetch('/api/solicitudes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => ({}));
      // 502/504 without a JSON body: the proxy reached Render while the service was still starting.
      if (!result.error && [502, 503, 504].includes(response.status)) throw new Error('El servicio se está iniciando. Espera un minuto y vuelve a enviar: tus datos siguen en el formulario.');
      if (!response.ok) throw new Error(result.error || 'No pudimos registrar la solicitud. Inténtalo nuevamente en unos minutos.');
      form.reset();
      setStatus('success', `Solicitud enviada. Guarda este código por si Administración te lo pide:<strong class="code">${escape(result.reference || '')}</strong>`);
    } catch (error) {
      const offline = error instanceof TypeError;
      setStatus('failure', escape(offline ? 'No hay conexión. Revisa tu señal e inténtalo otra vez: tus datos siguen en el formulario.' : error.message));
    } finally {
      submit.disabled = false;
      submit.textContent = 'Enviar solicitud';
    }
  });

  $('download-link').addEventListener('click', (event) => {
    if (event.currentTarget.getAttribute('aria-disabled') === 'true') event.preventDefault();
  });
  $('year').textContent = String(new Date().getFullYear());
  loadRelease();
  // Wake the request service (it sleeps when idle) while the visitor fills in the form.
  fetch('/api/salud', { cache: 'no-store' }).catch(() => {});
})();
