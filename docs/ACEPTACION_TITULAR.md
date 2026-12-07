# MisFinanzas 2.7.6 · Aceptación del titular

Usa la web y la APK que figuren juntas en la entrega. Comprueba en Acerca de que ambas muestran 2.7.6. Empieza por la web. Pasa al teléfono cuando termines el recorrido web y utiliza datos de prueba identificables en ambos.

| Recorrido | Resultado esperado |
| --- | --- |
| Acceso y bloqueo en web | Usa el ojo para mostrar y ocultar la contraseña. Bloquea la aplicación y pulsa **Salir** desde el bloqueo. Comprueba que vuelve al inicio de sesión y que puedes entrar de nuevo. |
| Actualización, huella y bloqueo en Android | Instala la APK firmada encima de la versión anterior. Confirma datos y configuración. Ingresa con la contraseña y habilita la huella. Cierra y vuelve a abrir la aplicación, y repite tras reiniciar el teléfono. Bloquea, desbloquea con huella y prueba la alternativa con contraseña. Después bloquea y pulsa **Salir**. El próximo ingreso debe pedir contraseña. |
| Inicio y finanzas | En Inicio e Indicadores cambia el período y contrasta saldos. Registra una compra a cuotas y un abono parcial. Comprueba el importe debitado una sola vez, el saldo de capital, el cupo y el desglose de intereses y cargos. Verifica en el historial el pago real frente a la cuota estimada. |
| Cartera y obligaciones | Registra un cobro de préstamo otorgado y verifica la separación de capital e intereses. Confirma que el calendario y los saldos reflejan el cobro y que una obligación con varios componentes conserva su desglose. |
| Sincronización y avisos | Cambia un registro de prueba en web y compruébalo en Android. Cambia otro en Android y compruébalo en web. Con el teléfono temporalmente desconectado, lee o pospón un aviso. Al reconectar, verifica que se aplica una sola vez. Resuelve un aviso desde web y verifica que se retire en el teléfono. |
| Seguridad, dispositivos y respaldo | Con una identidad sintética inscrita en MFA, autoriza un dispositivo y comprueba el aviso. Desde otra sesión autorizada, revoca el dispositivo y verifica que pierde acceso al reconectar. Conecta la cuenta de Drive de ensayo, guarda un cambio, verifica el respaldo y recupera un alcance que no reemplace el historial. Comprueba que la identidad de pruebas sigue disponible. |
| Recuperación de emergencia | Genera un código con una identidad sintética, inicia sesión con contraseña y usa el código para reemplazar el autenticador. Verifica que no hay acceso financiero hasta comprobar un TOTP del nuevo autenticador. Confirma que el código anterior no se puede reutilizar. |

Reporta solamente diferencias entre el resultado esperado y lo observado, indicando web o Android, versión y paso. La confirmación de aceptación y la ejecución de **Lanzar definitiva** son decisiones separadas.
