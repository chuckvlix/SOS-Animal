import type {
  AboutMissionContent,
  CommunityHighlight,
  HeroContent,
  ProcessStep,
} from "../types/ui";

export const HERO_CONTENT: HeroContent = {
  titleStart: "Protege y defiende a",
  titleHighlight: "los animales",
  description:
    "¿Presenciaste un caso de maltrato animal o biocidio? Actúa ahora y genera tu denuncia en 5 pasos, o ubica de inmediato un centro veterinario de urgencia.",
  primaryCta: {
    label: "Denunciar Maltrato (SOS)",
    href: "/denunciar",
  },
  secondaryCta: {
    label: "Ver Veterinarias y Zoonosis",
    href: "/centros-de-atencion",
  },
  image: {
    src: "/images/hero-pets.webp",
    alt: "Dos perros golden retriever descansando junto a un gato gris recostado boca arriba entre ambos",
    width: 880,
    height: 880,
  }
};

export const ABOUT_MISSION_CONTENT: AboutMissionContent = {
  titleStart: "Porque cada vida merece",
  titleHighlight: "respeto y justicia",
  description:
    "SOS Animal reúne orientación jurídica, educación preventiva en un espacio claro y un directorio georreferenciado de Zoonosis y centros veterinarios accesibles para toda la población.",
  points: [
    "Acceso inmediato a normativa, mapas y educación",
    "Ruta guiada en 5 pasos para generar tu Documento de Denuncia",
    "Red de Zoonosis (CEMZOO) y clínicas veterinarias",
    "Información sobre campañas de vacunación y esterilización",
  ],
  cta: {
    label: "Conocer marco legal",
    href: "/normativa",
  },
  image: {
    src: "/images/about-mission-960.webp",
    srcSet: "/images/about-mission-640.webp 640w, /images/about-mission-960.webp 960w",
    sizes: "(max-width: 1023px) 100vw, 460px",
    alt: "Perro y gato descansando juntos sobre césped verde bajo protección y cuidado responsable",
    width: 960,
    height: 640,
  },
};

export const COMPLAINT_PROCESS_STEPS: readonly ProcessStep[] = [
  {
    stepNumber: "01",
    title: "Tipifica el caso",
    description:
      "Elige entre Maltrato (Art. 350 bis) o Biocidio (Art. 350 ter) y consulta la ficha jurídica correspondiente.",
    tag: "Paso 1",
    icon: "sos",
    accent: "sos",
  },
  {
    stepNumber: "02",
    title: "Registra los hechos",
    description:
      "Indica fecha, dirección, ubicación opcional en mapa, datos de denunciado(s), relato y descripción del animal.",
    tag: "Paso 2",
    icon: "map",
    accent: "secondary",
  },
  {
    stepNumber: "03",
    title: "Adjunta pruebas",
    description:
      "Incluye testigos opcionales y hasta 3 fotografías de respaldo para el Anexo Fotográfico.",
    tag: "Paso 3",
    icon: "shield",
    accent: "secondary",
  },
  {
    stepNumber: "04",
    title: "Tus datos y revisión",
    description:
      "Completa tu identidad, elige Fiscalía o FELCDA y revisa la vista previa oficial del documento.",
    tag: "Paso 4",
    icon: "legal",
    accent: "primary",
  },
  {
    stepNumber: "05",
    title: "Imprime o descarga tu PDF",
    description:
      "Emite tu Documento de Denuncia, imprímelo o descárgalo y revisa dónde presentarlo presencialmente.",
    tag: "Paso 5",
    icon: "cases",
    accent: "primary",
  },
];

export const COMMUNITY_HIGHLIGHTS: readonly CommunityHighlight[] = [
  {
    title: "Centros de atención veterinaria y dónde denunciar",
    description:
      "Consulta el mapa interactivo con CEMZOO, clínicas veterinarias con urgencias e instituciones públicas receptoras de denuncias en Sucre.",
    href: "/centros-de-atencion",
    ctaLabel: "Explorar centros de atención",
    image: {
      src: "/images/community-vet.webp",
      alt: "Médico veterinario examinando a un cachorro sobre una mesa clínica",
      width: 640,
      height: 420,
    },
  },
  {
    title: "Cuidado de mascotas y cartillas de vacunas",
    description:
      "Encuentra información didáctica sobre cuidados preventivos, esterilización, vacunación por edades y cartillas descargables en PDF.",
    href: "/salud-y-vacunas",
    ctaLabel: "Ver cuidados y cartillas",
    image: {
      src: "/images/community-campaigns.webp",
      alt: "Gatito rubio y cachorro golden retriever sostenidos juntos con cariño",
      width: 736,
      height: 414,
    },
  },
  {
    title: "Derechos, responsabilidades y normativa vigente",
    description:
      "Conoce los derechos reconocidos por ley, las obligaciones de tenencia responsable y los documentos oficiales disponibles.",
    href: "/normativa",
    ctaLabel: "Conocer normativa y derechos",
    image: {
      src: "/images/community-education.webp",
      alt: "Persona abrazando con afecto a un perro feliz al aire libre",
      width: 640,
      height: 420,
    },
  },
];
