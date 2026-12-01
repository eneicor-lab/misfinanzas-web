# NOT-09 — contrato de estado compartido

La fuente persistente es mf_next.module_state/notifications. Web y Android deben conciliar acciones locales pendientes con la revisión remota; leer, descartar y atender una obligación son operaciones diferentes. La capacidad nativa solo consulta identificadores opacos y estados, y solo modifica avisos mediante acciones limitadas vinculadas a una sesión válida.

Comprobación focalizada: tests/shared-notification-real-276.cjs, con Auth y PostgreSQL aislados en GitHub Actions. No se ejecuta contra producción. La implementación no se declara entregada hasta integrar el cliente Android y verificar ambos sentidos.
