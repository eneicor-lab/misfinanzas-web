# MisFinanzas2.7.5

Aplicación financiera personal, web y Android, de un único titular.

- Web: https://eneicor-lab.github.io/misfinanzas-web/?v=2.7.5
- APK: https://github.com/eneicor-lab/misfinanzas-web/releases/download/v2.7.5/MisFinanzas-2.7.5-signed.apk
- Fuente APK: 128df8be103d1edb35dab1f33b8a0ab4142c60ca; código34, firmante original.
- SHA256: 6c7eff122b06622c6138c167f3d5ef9dabed456d32c0fd53250769dc88791f4f
- Build/QA afectada: https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46490235554

SEG-BIO-01: activación voluntaria de huella en Seguridad y acceso después de iniciar sesión por contraseña. BiometricPrompt/Keystore protegen el acceso local sujeto a sesión remota vigente. Contraseña siempre disponible; cerrar sesión elimina la credencial biométrica. No se almacenan huellas ni contraseñas en texto plano. Web sin controles biométricos. Pruebas de cifrado/sesión y cliente con puente controlado; la huella física requiere aceptación en el teléfono.

Conserva Inicio, Indicadores, filtros, catálogo padre/subcategoría opcional, cuentas editables/predeterminadas/ocultas y FIN-01. Actualizar Android sin desinstalar ni borrar datos. No repetir SQL ya ejecutado. Publicación no equivale a aceptación del titular. Lanzar definitiva nunca se ejecuta al instalar o desplegar.

No publicar datos financieros, credenciales ni procedimientos internos privados.

Creado por: Eduardo Neisa Cortés
