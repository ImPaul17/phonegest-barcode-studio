# Cambios

## 1.0.6b

- Corregido **Guardar como PDF** en la edición web: ahora genera y descarga directamente el archivo `.pdf` vectorial A4 con su nombre resuelto en lugar de abrir el diálogo de impresión (`window.print()`), que queda reservado al botón **Imprimir**.
- Nuevo botón y menú **Fechas** integrado en la barra de Vista previa: incluye el interruptor para mostrar/ocultar fechas, relleno automático **por tramos** (empezar en fecha X durante N códigos, saltar a fecha Y, elegir qué hacer con los restantes), **por bloques** (+días y filtro de días laborables), **fecha única**, selector de alcance (**Todos**, **Solo vacíos** o **Rango #**) y borrado rápido, manteniendo los botones **+** sobre la hoja para edición individual y soporte completo de **Deshacer** (`Ctrl+Z`).
- Las fechas se colocan a la izquierda sin desplazar las barras ni el identificador centrado; se pueden ocultar sin borrarlas. El calendario permite elegir, escribir, cambiar o quitar la fecha de cada etiqueta.

## 1.0.6

- Retirado Liquid Glass y el avatar PG de la cabecera. Las sesiones anteriores con ese tema pasan al modo oscuro.
- Numeración inicial editable: permite borrar el valor y escribir otro número.
- Las fechas individuales aparecen a la izquierda de cada etiqueta sin desplazar las barras ni el identificador centrado en PDF y PNG, y se conservan al editar, ordenar, deshacer y guardar proyectos.
- Menú de exportación de imágenes con ZIP o PNG sueltos en una carpeta.
- Variables para el título del documento y el nombre del archivo: `{total}`, `{fecha}`, `{fecha_iso}`, `{hora}`, `{paginas}`, `{inicio}`, `{final}`, `{primero}` y `{ultimo}`.
- Zoom con la rueda del ratón, desplazamiento de la hoja al arrastrar y botón Ajustar para volver a centrarla.
- Distribuciones 2, 4 y 7 por página. Opción por columnas marcada como próximamente.
- Créditos de ImPaul en la aplicación, el instalador y el repositorio.
- Asistente de instalación oscuro, con elección de carpeta/disco y acceso directo al escritorio.
- Cambio de ubicación desde Configuración mediante el instalador verificado de la misma versión, guardando antes la sesión. El asistente registra el hash de su copia para permitir el cambio sin conexión desde la primera instalación.

La generación de códigos continúa funcionando sin conexión. Las actualizaciones y la recuperación de un registro de instalador ausente usan GitHub; nunca envían los identificadores.
