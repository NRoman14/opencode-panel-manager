# Gestor de paneles para OpenCode

Organiza el chat, los paneles de extensiones y la barra nativa de OpenCode mediante divisiones redimensionables y grupos de pestañas.

## Características

- Editor visual con arrastre de pestañas y separadores, controles de teclado y vista previa.
- Seis distribuciones predefinidas, plantillas personalizadas y selección global o por proyecto.
- Guardado transaccional: Cancelar descarta los cambios y recupera la distribución anterior.
- Integración de la barra nativa y documentos temporales, como diferencias de Git, en el área del chat.
- Restauración de la geometría nativa al desactivar la extensión.

## Requisitos

- OpenCode **2.6.4**.
- Node.js 24 o posterior para las pruebas de lógica; Node.js 26.4 o posterior para el runtime Node de OpenTUI.
- Bun 1.3.14 o posterior para el runtime de terminal y sus pruebas.

## Instalación

Desde la raíz del repositorio:

```sh
npm ci
```

Añade la ruta absoluta del repositorio a la lista `plugins` de `cli.json` en el directorio de configuración de OpenCode, sin sustituir las entradas existentes:

```json
{
  "plugins": [
    {
      "package": "C:/plugins/panel-manager"
    }
  ]
}
```

Sustituye la ruta del ejemplo por la ubicación real y reinicia OpenCode. La extensión puede activarse o desactivarse desde `/plugins`.

## Uso

| Control | Acción |
| --- | --- |
| `/paneles` | Mostrar u ocultar los paneles administrados. |
| `/paneles-plantillas` o `/paneles plantillas` | Abrir el editor de distribución. |
| `/paneles-config` | Configurar la visibilidad de los paneles. |
| Ctrl+X, R | Mostrar u ocultar los paneles. |
| Ctrl+X, B | Mostrar u ocultar la barra nativa. |
| Ctrl+X, ←/→ | Recorrer las vistas. |
| Escape | Volver al editor del chat o cancelar el diálogo activo. |

## Funcionamiento

Las plantillas guardan divisiones, proporciones, ubicación y orden de paneles, grupos de pestañas y selección activa. No contienen conversaciones, archivos ni preferencias internas de otras extensiones. Una selección de proyecto tiene prioridad sobre la global. Las plantillas predefinidas son de solo lectura: modificarlas crea una plantilla personalizada.

En el editor, Tab recorre regiones, X/Y divide en columnas o filas, las flechas ajustan proporciones y Ctrl+S guarda. Las operaciones de creación, renombrado y eliminación permanecen en borrador hasta guardar.

## Compatibilidad y límites

La integración de geometría utiliza estructuras internas de OpenCode 2.6.4. No se aplica a versiones desconocidas. La coexistencia con paneles oficiales a pantalla completa y terminales embebidas requiere validación adicional.

## Desarrollo

```sh
npm test
npm run typecheck
```

Las pruebas de lógica no sustituyen la comprobación interactiva en OpenCode. Cualquier cambio en adaptadores internos requiere verificar la versión del host y el ciclo de activación y descarga.
