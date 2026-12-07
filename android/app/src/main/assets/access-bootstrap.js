const form = document.getElementById('loginForm');
const status = document.getElementById('accessStatus');

function accessUnavailable(event) {
  event?.preventDefault();
  status.textContent = 'No se pudo cargar el acceso a MisFinanzas. Recarga la página y, si persiste, comprueba tu conexión.';
}

form.addEventListener('submit', accessUnavailable);
form.addEventListener('invalid', event => {
  status.textContent = event.target.id === 'email'
    ? 'Escribe una dirección de correo válida y vuelve a intentar.'
    : 'Escribe tu contraseña vigente o elige Recuperar acceso.';
}, true);

try {
  await import('./integrated.js?v=2.7.6-access-fix');
  if (typeof form.onsubmit !== 'function') accessUnavailable();
  else form.removeEventListener('submit', accessUnavailable);
} catch {
  accessUnavailable();
}
