// ===============================================
//  CONFIGURACIÓN DE PUNTOS (huevos)
//  Para agregar un huevo: copia un bloque y pon activo:true
// ===============================================
export const CONFIG = {
  totalHuevos: 3,
  radioActivacion: 18,   // metros: se activa el huevo
  radioSalida: 28,       // metros: histéresis para no parpadear en el borde
  precisionMaxima: 35,   // descarta lecturas GPS con precisión peor a esto (m)
  muestrasSuavizado: 5,

  // Modo demostración: mantén presionado el logo MUCHGo del radar
  // y el huevo se oculta a esta distancia, hacia donde apunta tu celular.
  demoDistancia: 60,     // metros
  demoPresion: 2000,     // milisegundos que hay que mantener presionado

  puntos: [
    {
      id: "trex",
      activo: true,
      lat: 16.753554,      // <-- CAMBIA por tu punto GPS
      lng: -93.115433,     // <-- CAMBIA por tu punto GPS
      colorHuevo: "#d9a25f",
      dino: {
        nombre: "TYRANNOSAURUS REX",
        apodo: "El rey de los lagartos tiranos",
        imagen: "assets/dinos/trex.png",   // PNG con fondo transparente (respaldo si falla el video)
        video: "assets/dinos/trex.mp4",     // se repite en bucle mientras dura la narración
        narracionAudio: "assets/audio/narracion-trex.mp3", // si no existe, usa voz del sistema
        narracionTexto:
          "Has descubierto al Tyrannosaurus rex, el rey de los lagartos tiranos. " +
          "Vivió hace sesenta y ocho millones de años, al final del período Cretácico, en lo que hoy es Norteamérica. " +
          "Medía hasta doce metros de largo y pesaba más de ocho toneladas. " +
          "Su mordida es una de las más poderosas de todos los animales terrestres que han existido: podía triturar hueso. " +
          "Pero cuidado… está a punto de escapar.",
        datos: [
          ["PERÍODO", "Cretácico sup."],
          ["ANTIGÜEDAD", "68–66 M años"],
          ["LONGITUD", "Hasta 12 m"],
          ["PESO", "8 – 9 t"],
          ["DIETA", "Carnívoro"],
          ["MORDIDA", "Tritura hueso"]
        ]
      }
    },
    { id: "huevo2", activo: false, lat: 0, lng: 0, colorHuevo: "#7fbf7a", dino: null },
    { id: "huevo3", activo: false, lat: 0, lng: 0, colorHuevo: "#8fa7d6", dino: null }
  ],

  // Archivos opcionales de efectos. Si no existen, se sintetizan en vivo.
  sfx: {
    rugido: "assets/audio/rugido.mp3",
    encontrado: "assets/audio/encontrado.mp3", // "Has encontrado uno de los huevos, toca para descubrirlo"
    musica: "assets/audio/musica.mp3"
  },

  textoEncontrado: "¡Has encontrado uno de los huevos! Toca para descubrirlo."
};
