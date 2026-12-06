# Evidencia de la candidata 2.7.6

Esta matriz complementa requirements-276.json. «Evidencia parcial» indica el comportamiento observado y deja pendiente la aceptación del requisito completo.

| Requisito | Grupo | Verificación observada |
| --- | --- | --- |
| UX-BASE-01 | Línea base visual | Manifiesto SHA-256 del paquete aprobado sin discrepancias. Inicio: cuatro tarjetas del diseño, comparación del período, accesos rápidos y recuentos con saldos del libro. Pendiente fidelidad integral pantalla por pantalla. |
| UX-SEG-01 | Visibilidad de contraseña | Chromium con datos sintéticos: alternancia en acceso y bloqueo, conservación del valor y retorno a máscara sin conservar contraseña al salir. |
| SEG-BLO-01 | Bloqueo | Chromium con datos sintéticos: salida desde bloqueo manual, vuelta al acceso y ocultamiento de la aplicación en web y con puente Android controlado. Desbloqueo por contraseña y bloqueo por inactividad aprobados con reloj controlado en dos proyectos Chromium. Pendiente prueba de la APK final. |
| SEG-BIO-01 | Acceso habitual Android | Chromium con puente controlado: solicitud automática al reabrir después de activar la huella, cancelación con contraseña disponible y reapertura autenticada con sesión de prueba vigente. Pendiente prueba de la APK final en emulador y del sensor físico. |
| ENT-01 | Entrega simultánea | Web pública HTTP 200 en 2.7.5. La cadena de entrega usa revisión, ejecución y checksum de la APK vigente. Prueba sintética del verificador: acepta el artefacto de la revisión, rechaza revisión y checksum distintos, y permite el paso de actualización dentro de la misma ejecución solo tras el trabajo de firma. Falta ejecutar la cadena en GitHub Actions sobre la revisión final y verificar ambas publicaciones. |
| AYU-01 | Ayuda y manual | Centro de ayuda integrado en navegador |
| AYU-02 | Ayuda y manual | Búsqueda de Coomeva en el Centro de ayuda |
| AYU-03 | Ayuda y manual | Prueba agrupada tests/help-guide-browser-276.cjs en Chromium: ayuda de campo, enlace al módulo, ancho 360/1366, recursos locales y confirmación guiada. |
| AYU-04 | Ayuda y manual | Prueba agrupada tests/help-guide-browser-276.cjs en Chromium: ayuda de campo, enlace al módulo, ancho 360/1366, recursos locales y confirmación guiada. |
| AYU-05 | Ayuda y manual | Los 25 temas incluyen procedimientos con pasos. |
| AYU-06 | Ayuda y manual | Los 25 temas incluyen ejemplos. |
| AYU-07 | Ayuda y manual | Los 25 temas incluyen preguntas y respuestas. |
| AYU-08 | Ayuda y manual | Manual HTML descargable desde el navegador |
| AYU-09 | Ayuda y manual | Contenido de ayuda y manual generado desde la misma fuente versionada |
| AYU-10 | Ayuda y manual | Cada tema tiene un identificador único y referencias a requisitos. |
| AYU-11 | Ayuda y manual | Ayuda web recargada sin conexión. Validación Android específica pendiente. |
| AYU-12 | Ayuda y manual | Prueba agrupada tests/help-guide-browser-276.cjs en Chromium: ayuda de campo, enlace al módulo, ancho 360/1366, recursos locales y confirmación guiada. |
| AYU-13 | Ayuda y manual | Cobertura de módulos sin faltantes y comprobación agrupada de los 25 temas. |
| AYU-14 | Ayuda y manual | Prueba agrupada tests/help-guide-browser-276.cjs en Chromium: ayuda de campo, enlace al módulo, ancho 360/1366, recursos locales y confirmación guiada. |
| AYU-15 | Ayuda y manual | Tema de novedades versionado con referencia AYU-15. |
| ASI-01 | Asistentes guiados | Pendiente de evidencia individual |
| ASI-02 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| ASI-03 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| ASI-04 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| ASI-05 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| ASI-06 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| ASI-07 | Asistentes guiados | Asistente compartido verificado en Chromium con formulario sintético y confirmación explícita. Recorrido específico por módulo aún pendiente. |
| GFI-01 | Gestión financiera | Actions 46638825407: comparación de saldo sin aplicar ajustes y apertura del historial de conciliación. |
| GFI-02 | Gestión financiera | Calendario visible en 360, 768 y 1366 píxeles. Caso funcional de programación ejecutado antes del fallo intermedio de movimientos. |
| GFI-03 | Gestión financiera | Flujo proyectado y programación ejercitados en el tramo previo al fallo intermedio de movimientos. Vistas responsive en el recorrido final. |
| GFI-04 | Gestión financiera | Pendiente de evidencia individual |
| GFI-05 | Gestión financiera | Cierre mensual y revisión 1 en navegador |
| OPE-01 | Operaciones | Búsqueda global y consulta del movimiento correspondiente |
| OPE-02 | Operaciones | Creación de plantilla desde movimiento existente |
| OPE-03 | Operaciones | Duplicación revisada desde un movimiento existente |
| OPE-04 | Operaciones | Descarga Excel y prueba del contenido OOXML y CSV |
| OPE-05 | Operaciones | Estado sin evidencia muestra «Sin verificar» y evita enlaces a consolas |
| NOT-01 | Notificaciones Android | Notificación real publicada en emulador API 35 |
| NOT-02 | Notificaciones Android | Revocación y restitución del permiso de Android en emulador 46551263081. |
| NOT-03 | Notificaciones Android | Pendiente de evidencia individual |
| NOT-04 | Notificaciones Android | Pendiente de evidencia individual |
| NOT-05 | Notificaciones Android | Tres acciones y navegación inmutable observadas en la notificación. Acción de lectura y cola cifrada ejercitadas. |
| NOT-06 | Notificaciones Android | Pendiente de evidencia individual |
| NOT-07 | Notificaciones Android | Visibilidad privada y contenido genérico del aviso en emulador |
| NOT-08 | Notificaciones Android | Pendiente de evidencia individual |
| NOT-09 | Notificaciones Android | Lectura en ambos sentidos en PostgreSQL/PostgREST aislados. El emulador verificó la cola cifrada aislada, ambos sentidos, reprogramación, resolución y cancelación. Se corrigió además la persistencia de los avisos derivados al actualizar su fuente financiera. Sigue pendiente el recorrido en Android físico con conectividad real. |
| NOT-10 | Notificaciones Android | Reinicio, reinstalación de la misma APK con firma original y restauración del aviso observados en emulador API 35. Actualización sobre 2.7.5 y acceso confirmados en emulador 46646432565. Aceptación física pendiente. |
| NOT-11 | Notificaciones Android | Reintentos idempotentes y revisión persistente comprobados en aislado. Retirada nativa y permiso revocado/restablecido comprobados en emulador. |
| NOT-12 | Notificaciones Android | Prueba nativa en emulador 46551263081 con inspección de NotificationManager. |

- [Recorrido web focalizado y servicios aislados](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46547823996)
- [APK firmada y primera verificación nativa](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46548982299)
- [Prueba de reinicio observada desde Android](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46551263081)
- [Recuperación del respaldo del 30 de noviembre](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46383746825)

## Financiación y préstamos otorgados

SQL 024 quedó aplicado en MisFinanzas-DEV, rama main. La comprobación posterior confirmó el contrato, validadores de libro y de historial, denegación a anon y permiso a authenticated. No se registraron movimientos productivos. El control aislado [46639537807](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46639537807) pasó el redondeo de cuotas fijas, además de los recorridos financieros de dominio.

[La ejecución aislada 46638825407](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46638825407) verificó un plan de unificación manual después de un abono parcial, con capital remanente de 11.300 COP, compras de origen inactivas y cuentas de efectivo intactas.

[La ejecución aislada 46638426372](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46638426372) pasó la apertura de compra con amortización manual y el abono parcial de capital sin cambiar el número de cuotas completas. El chequeo de capacidades de préstamo admite los contratos 022 y 024.

El recorrido con Auth/PostgREST aislados [46637372381](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46637372381) aplicó dos veces SQL 024 y guardó un libro con abono parcial a tarjeta. Conservó el rechazo de acceso anónimo y el contrato 022 previo. La migración 024 no modifica tablas, usuarios ni RLS. Su versión de contrato mantiene el registro de capital real deshabilitado en clientes que aún usan el contrato 022 solamente.

| Criterios | Verificación y alcance pendiente |
| --- | --- |
| FIN-CRE-01–03 y FIN-CRE-08 | La proyección acepta cargos periódicos por producto, tasa EA/EM predeterminada de tarjeta y tasa particular de compra, incluido cero. El caso focalizado verifica que el cargo de manejo se cuenta una vez y mantiene el capital contractual. Prueba local de ajuste de interés identificable por cuota y fecha, preservando los demás vencimientos y el saldo. Queda pendiente validar todas las variantes de cotejo y ajuste. |
| FIN-CRE-04 y FIN-CRE-10 | El simulador calcula capital constante, cuota fija, cero interés y cuotas manuales con fechas y conversión EA/EM. Las condiciones contractuales de préstamos recibidos y compras de tarjeta ofrecen estos métodos. Las proyecciones preservan el saldo de capital real tras abonos. La migración 024 habilita el capital real y conserva el recorrido histórico. La instalación productiva quedó confirmada. Queda la aceptación de las variantes de fecha, ajustes individuales y cartera otorgada. |
| FIN-CRE-05–07 y FIN-CRE-09 | Hay condiciones futuras, consolidación sin movimiento de efectivo y proyecciones con evidencia focalizada. Se añadió el vínculo explícito de abonos con una cuota y el cotejo acumulado de importes estimados y efectivamente pagados con cargos reales separados. Pendiente la validación integral de modalidades en contratos, ajustes por cuota y conciliación de todas las variantes. |
| FIN-PRE-01–10 | Desembolso, cobros parciales, discriminación de capital/interés y vigencias futuras probados en aislado. Alta vinculada al catálogo y planes con periodicidad configurable y pausa inicial. Pendiente verificación integral de amortización contractual y asignación de todos los tipos de cobro por cuota. |
| FIN-PRE-11–13 | La baja total por pérdida y su efecto patrimonial sin salida de efectivo tienen evidencia local. El formulario identifica el motivo, la categoría patrimonial y el efecto de la baja al confirmar. Pendiente validar el recálculo exacto de cuotas tras cada tipo de condonación parcial. |
| FIN-PRE-15 | Recuperación tras cierre comprobada en el dominio: abono a cuenta elegida, conservación de la baja original y del cierre, clasificación separada, reintento idempotente y rechazo de exceso. Pendiente prueba integral en navegador y Android. |
| FIN-PRE-16 | Se incorporó la pausa por préstamo. Conserva fechas, importes y proyecciones, y registra la decisión en el historial. Actions 46553080270 comprobó en la misma notificación del servicio aislado la pausa y reactivación de una cuota pendiente. |
| FIN-PRE-14 | Se añadieron condiciones futuras, gracia y registro de capital pactado. El estado de cumplimiento deriva del capital realmente recibido. Pendiente validar el flujo completo con historia de refinanciación y acuerdos por importe inferior. |
| FIN-PRE-17 | Cartera filtrable por beneficiario y por estado, con principal vencido y antigüedad, cobros, bajas y recuperaciones. El dominio tiene evidencia focalizada. |
| SEG-REC-01 | Recuperación cifrada desde Drive verificada en aislado para 18 tablas. El navegador bloquea la restauración que eliminaría historial reciente. |
| SEG-BIO-01 y SEG-INT-01 | Se conserva la línea base de acceso biométrico y un estado interno sin enlaces a consolas en la prueba web. Pendiente aceptación física y cobertura individual de integración. |

El titular confirmó la instalación de 022 en el proyecto existente. La web 2.7.5 corresponde al commit 9890a5a2712863ce70bdcf9be41795d530d5718a durante la verificación de esta candidata.

## Revisión firmada para aceptación

- Fuente de aplicación cce786222754dddfb09b8d53d569c30d47442cd1. APK SHA-256 6849a230c57956b345fb4096760dfc0e77de72430013692865976776bdb6c102.
- [Finanzas aisladas y compilación de la APK firmada](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46645133657). El primer recorrido agotó el tiempo de captura de la pantalla inicial.
- [Actualización sobre la 2.7.5 y pantalla de inicio de sesión](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46646432565). Se reutilizó la misma APK, se conservó la identidad del paquete y se verificó el arranque en emulador.
- [Guía única del titular](ACEPTACION_TITULAR.md). Los recorridos en teléfono físico y los criterios con evidencia parcial no se marcan como aceptados.

## Control de integración ejecutado el 01/12/2026 — Chat 6

- Commit de activación `bb912536` (mismo código de aplicación que `0ad4577`): Actions [46711053276](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46711053276) aprobó `real-auth-finance` y compiló/firmó la APK, pero la inspección de acceso Android fue interrumpida por un diálogo de ANR de Pixel Launcher en el emulador. No se aprobó ese trabajo.
- Commit `2b7ce32`: se corrigió exclusivamente `tools/qa-integrated-android-i.py` para recuperar ese diálogo y mantener la validación estricta del inicio de sesión. En Actions [46712536419](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46712536419), el primer intento firmó una APK pero la descarga de una dependencia del entorno aislado devolvió HTTP 618. Tras reintentar solo `signed-apk`, quedaron aprobados `real-auth-finance`, `signed-apk` y la prueba nativa: acceso Android tras actualización, notificaciones compartidas y reinicio. SHA-256 de APK firmada del intento aprobado: `e4f517878b8ced71ea0561affd121c52ca0603f90d6f0116c7a00245ecb9651f`. El trabajo `signed-upgrade` falló antes de analizar la APK porque no encontraba `sdkmanager`.
- Commit `2ac8850`: corrección focalizada del workflow de actualización para inicializar Android SDK. Actions [46714194880](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46714194880) aprobó integración aislada; por la marca `[ui-only]` omitió deliberadamente otra compilación de APK. La verificación de actualización corregida aún no se ha ejecutado.
- Permanece pública 2.7.5. PR #8 continúa abierto. No se ha publicado una pareja web/APK 2.7.6 ni ejecutado `Lanzar definitiva`.
- **Bloqueos reales para entrega integral:** fidelidad gráfica de pantallas adicionales sin evidencia completa y cobertura funcional pendiente según matriz. La aprobación de las pruebas nativas aisladas no equivale a aceptación del diseño, aprobación física ni publicación conjunta. Reutilizar la evidencia anterior; no recompilar la APK hasta cerrar cambios pendientes y ejecutar una única validación final de upgrade.

## Continuidad Chat 6 — QA visual y navegación (01/12/2026)

- Revisión de aplicación y recursos compartidos: [PR #8](https://github.com/eneicor-lab/misfinanzas-web/pull/8), commit de control `fd0876e`. HTML, CSS y JS de `web/` y `android/app/src/main/assets/` se mantuvieron sincronizados durante las correcciones.
- Corregidas, sin modificar reglas financieras: navegación Android de cuatro secciones y pantalla Más; Beneficiarios/Categorías separados; barra móvil compacta; tarjetas resumen con importes legibles; tablas de cuatro o más columnas representadas como registros etiquetados; barra inferior navegable; iconos de escritorio y acciones web de cabecera con nombres accesibles únicos; tablas web anchas confinadas a desplazamiento interno.
- Pruebas sintéticas aisladas con autenticación y recorrido de escritorio/móvil: Actions [46730701385](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46730701385), [46731381314](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46731381314), [46732096784](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46732096784) y [46736334104](https://github.com/eneicor-lab/misfinanzas-web/actions/runs/46736334104) terminaron satisfactoriamente. Última: `real-auth-finance=success`; `native-compile` y `signed-apk` omitidos intencionalmente con `[ui-only]`. Evidencia en `integrated-real-services-fd0876e098015f9a545812b95b353d34bd72491b`.
- Fallos intermedios corregidos sin aprobarlos falsamente: componente demostrativo servido en lugar del inicio real, dependencias Chrome/ffmpeg, locadores de navegación, nombres accesibles duplicados, desbordamiento de Calendario a 360px y ancho mínimo de tablas web que interfería con menú Android. La ejecución de cierre es la evidencia prevalente para los cambios de este frente.
- Sigue pendiente cotejo integral de **todas** las pantallas contra paquete visual aprobado, cierre de criterios parciales y pendientes de `docs/requirements-276.json`, compilación/actualización de APK firmada sobre revisión final y publicación web/APK idénticas en 2.7.6. No utilizar la APK firmada de `2b7ce32` como si incorporara los ajustes posteriores.
- `main` y release públicos siguen 2.7.5. No se ejecutó `Lanzar definitiva` ni se validó físicamente huella. Este registro es evidencia parcial, no aceptación ni cierre integral.

### DEC-MF-009 · retiro de la transición destructiva
- Web y Android retiraron el diálogo y las llamadas de mutación de la transición histórica. Se conserva la recuperación local cifrada de recibos históricos completados.
- SQL 043 candidata sustituye el cuerpo de `release_admin(uuid,text,jsonb)` por una denegación y revoca ejecución a roles API. No opera sobre tablas ni ejecuta limpieza.
- PostgreSQL local sintético: dos aplicaciones de 043, rechazo de ejecución a roles API y al propietario de la función, conservación de los datos. JavaScript: opción histórica inaccesible, recibo histórico reconocido, 56 recursos web/Android idénticos.
- Pendientes: inventario de rutas de servidor desplegadas, inspección de estados históricos abiertos, QA integral en aislado y verificación antes de aplicar 043. No se modificó Supabase real.

### DEC-MF-009 · consulta y estado del usuario de pruebas
- Web y Android reutilizan Seguridad y acceso. El panel consulta la condición de administrador, y el servidor exige administrador activo y MFA AAL2 para consultar, habilitar o suspender la única identidad de pruebas configurada.
- SQL 044 candidata concede ejecución solo a los dos RPC acotados de 042. La suspensión revoca sesiones de la identidad de pruebas. No concede privilegios sobre tablas ni habilita reinicio de datos.
- PostgreSQL local sintético: se verificaron estado, suspensión, reactivación, revocación exclusiva de la identidad de pruebas y denegación a anónimo, usuario real no administrador y administrador sin AAL2. Regresión `npm test` y paridad de 56 recursos aprobadas.
- Pendientes: Auth real y navegador, provisionamiento de la identidad permanente, respaldo verificado y reinicio acotado con confirmación. 044 no aplicada en producción.


### Integración de entrega — 2026-12-06
Chat 7 verifica que el run 47632660064 omitió QA autenticada por condición de mensaje del commit. Activar el workflow existente mediante marcadores [deliver-apk] [focused-ui], sin modificar producción ni publicar automáticamente. La firma y el ensayo de actualización quedan sujetos a éxito de QA y recuperación de identidad existente.
