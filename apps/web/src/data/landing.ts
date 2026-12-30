import type {
  ClosingCtaContent,
  CommunityHighlight,
  HeroContent,
  ProcessStep,
} from "../types/ui";

export const HERO_CONTENT: HeroContent = {
  titleStart: "Protege y defiende a",
  titleHighlight: "los animales",
  description:
    "¿Presenciaste un caso de maltrato animal o biocidio? Actúa ahora y genera tu denuncia paso a paso, o ubica de inmediato un centro veterinario de urgencia.",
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

export const CLOSING_CTA_CONTENT: ClosingCtaContent = {
  title: "Tu acción puede cambiar una vida hoy",
  paragraphs: [
    "Ya sea denunciando una injusticia, compartiendo esta plataforma con tus vecinos o informándote sobre cuidado responsable, cada paso suma para erradicar el maltrato animal en Sucre.",
    "Te invitamos a utilizar estas herramientas, compartirlas con tu entorno y ser parte activa de una ciudad más justa y empática.",
  ],
  shareLabel: "Compartir plataforma",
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
    title: "Relata los hechos con guía paso a paso",
    description:
      "Responde preguntas claras sobre lo ocurrido: fecha, lugar, descripción de los hechos. No necesitas conocimientos jurídicos previos.",
    icon: "sos",
    accent: "sos",
  },
  {
    stepNumber: "02",
    title: "Descarga e imprime tu documento",
    description:
      "La plataforma organiza tu información en un formato de denuncia formal y coherente listo para imprimir y firmar.",
    icon: "cases",
    accent: "primary",
  },
  {
    stepNumber: "03",
    title: "Preséntalo ante las autoridades",
    description:
      "Te indicamos ante qué instancia corresponde presentar tu denuncia en Sucre para que el caso siga su curso legal.",
    icon: "legal",
    accent: "secondary",
  },
];

export const COMMUNITY_HIGHLIGHTS: readonly CommunityHighlight[] = [
  {
    title: "Centros de atención veterinaria y dónde denunciar",
    description:
      "Explora el mapa interactivo de Sucre con veterinarias e instituciones de apoyo para saber exactamente a dónde acudir.",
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
      "Encuentra información didáctica sobre cuidados, vacunación por edades y esterilización en cartillas descargables.",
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
      "Conoce los derechos reconocidos por ley, las obligaciones de tenencia responsable y la normativa oficial.",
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
