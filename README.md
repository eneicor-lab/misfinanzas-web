# MisFinanzas2.7.6

Aplicación financiera personal de un único titular. Web y Android comparten autenticación e información financiera; Android conserva su firma existente. La transición al uso definitivo requiere la decisión expresa del titular y nunca se ejecuta durante el despliegue.

Esta integración recupera el alcance anterior y añade ayuda estructurada sin servicios externos, asistentes opcionales sobre los formularios existentes, préstamos otorgados y condiciones futuras, conciliación, calendario, proyecciones, cierre mensual, plantillas, búsqueda y exportaciónCSV/Excel. Las notificaciones comparten estado persistente y acciones pendientes conciliables entre web y Android; los avisos nativos respetan permisos, privacidad y restricciones del sistema.

La fuente de ayuda y del manual es web/help-content.js. No se mantienen textos equivalentes de forma independiente. Los controles y casos focalizados están en tests/*276* y en qa-operations-276.yml. Los estados efectivos de implementación y evidencia se registran en requirements-276.json; esta descripción no declara aceptación del titular.

Recuperación: conservar siempre los datos y la copia previa. Una exportación no es un respaldo integral. Después de registrar operaciones del nuevo modelo no se debe volver a un cliente2.7.5 que no las interprete: se conserva el motor compatible y se contienen escrituras si una corrección lo exige. Los scripts aditivos no ejecutan la transición ni eliminan usuarios o datos.

## Referencia histórica2.7.5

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

