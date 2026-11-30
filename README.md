# MUCHGo · Cacería Jurásica AR

Aplicativo web de realidad aumentada por GPS: radar con brújula hasta el punto, huevo 3D, revelación del dinosaurio (foto o video con narración) y captura en 3 toques.

## Probar en tu PC
No abras `index.html` con doble clic: el navegador bloquea los módulos JS en `file://`.
Ejecuta `iniciar.bat` (usa Python o Node), o abre la carpeta en VS Code con Live Server.
En la PC no hay GPS ni brújula reales: usa el modo demo.

## Publicar
Sube la carpeta completa a un repositorio y activa GitHub Pages. Requiere HTTPS: el GPS, la cámara y la brújula no funcionan sin él.

## Configurar el punto
En `config.js`, cambia `lat` y `lng` del punto `trex`. Para agregar más huevos, llena los bloques `huevo2` / `huevo3` y ponles `activo: true`.

## Archivos que tú colocas (todos opcionales)
- `assets/modelos/huevo.glb` → modelo 3D del huevo (si falta, usa un huevo procedural)
- `assets/dinos/trex.jpg` → fotografía hiperrealista, de preferencia en 4:3
- `assets/dinos/trex.mp4` → si prefieres video, ponlo en `video` dentro de config.js
- `assets/audio/narracion-trex.mp3` → narración (si falta, la lee la voz del sistema)
- `assets/audio/encontrado.mp3` → "¡Has encontrado uno de los huevos! Toca para descubrirlo."
- `assets/audio/rugido.mp3` → rugido real (si falta, se sintetiza)
- `assets/audio/musica.mp3` → música de fondo en bucle (si falta, se sintetiza)

## Modo demostración
Toca 5 veces seguidas "powered by SATA" (en el splash) o el logo MUCHGo (en el radar).
- Fijar el huevo en tu ubicación o 40 m al frente
- Simular la distancia con el deslizador
- Saltar directo al huevo
- Reiniciar el progreso

## Notas
- En iPhone, si el interruptor de silencio está activado, no se escucha el audio web.
- Para calibrar la brújula, mueve el celular dibujando un 8.
- three.js y las tipografías van incluidos en `lib/`; la app no depende de CDN.
