import type { OffenseMainType } from "../types";

export interface OffenseSheet {
  readonly key: string;
  readonly mainType: OffenseMainType;
  readonly title: string;
  readonly definition: string;
  readonly crimeAnalysis: string;
  readonly hypotheticalExample: string;
}

export const OFFENSE_SHEETS: readonly OffenseSheet[] = [
  {
    key: "maltrato-fisico",
    mainType: "MALTRATO",
    title: "Maltrato físico",
    definition:
      "El maltrato físico a los animales es cualquier acción u omisión realizada por una persona que causa daño, dolor, sufrimiento o lesiones a un animal de manera intencional. Incluye actos como golpearlo, patearlo, herirlo, quemarlo, someterlo a castigos físicos o no proporcionarle los cuidados necesarios para proteger su salud y bienestar. Estas acciones afectan su integridad física, su salud y su calidad de vida.",
    crimeAnalysis:
      "Art. 350 bis del Código Penal: Se configura el delito de tratos crueles cuando una persona causa a un animal, con ensañamiento o por motivos fútiles, sufrimiento grave y un daño que provoque la pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano. Esto puede producirse mediante golpes, patadas, quemaduras, mutilaciones u otras agresiones físicas que ocasionen las consecuencias descritas por la norma. Para establecer la responsabilidad penal, deberán acreditarse el sufrimiento grave, el daño ocasionado y las circunstancias de ensañamiento o motivos fútiles.",
    hypotheticalExample:
      "En una comunidad rural de Bolivia una persona golpea a un perro con un palo porque entró a su patio. El animal queda cojeando y con una herida. Un vecino lo lleva a una veterinaria; allí examinan y documentan las lesiones, y se informa el caso a las autoridades o servicios locales de protección animal.",
  },
  {
    key: "maltrato-psicologico",
    mainType: "MALTRATO",
    title: "Maltrato psicológico",
    definition:
      "El maltrato psicológico o emocional hacia los animales comprende toda acción, omisión o patrón de conducta intencional o negligente que provoca miedo intenso, angustia, estrés crónico, ansiedad, trauma o sufrimiento emocional en un animal, alterando su equilibrio conductual y su bienestar integral, aun cuando no existan agresiones físicas directas ni lesiones visibles en su cuerpo.",
    crimeAnalysis:
      "Art. 350 bis del Código Penal: Si las conductas de maltrato psicológico ocasionan sufrimiento grave y producen un daño que reúna las condiciones establecidas en el artículo 350 bis, como la pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano, y concurren el ensañamiento o los motivos fútiles, podría configurarse el delito de tratos crueles. La existencia del daño y su relación con la conducta del responsable deberán acreditarse mediante los correspondientes medios de prueba, incluidos los peritajes veterinarios.",
    hypotheticalExample:
      "En una vivienda de Sucre, un individuo grita diariamente a una perra cada vez que se acerca a pedir comida, golpea el suelo con un palo junto a ella y la encierra en un cuarto oscuro cada vez que emite algún sonido. Aunque nunca la golpea físicamente, la perra vive en pánico constante, tiembla y se orina cada vez que escucha pasos.",
  },
  {
    key: "maltrato-por-negligencia",
    mainType: "MALTRATO",
    title: "Maltrato por negligencia",
    definition:
      "El maltrato por negligencia es una forma de maltrato pasivo u omisivo que ocurre cuando el propietario, guardador o responsable de un animal deja de proporcionarle los cuidados básicos, recursos esenciales y condiciones mínimas indispensables para su supervivencia, salud, higiene y bienestar integral, poniendo en riesgo su vida o provocándole sufrimiento físico y emocional evitable.",
    crimeAnalysis:
      "Art. 350 bis del Código Penal: Cuando la omisión de cuidados por parte del responsable de un animal se traduce en una conducta que, con ensañamiento o por motivos fútiles, ocasiona sufrimiento grave y un daño que provoca la pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano, podría configurarse el delito de tratos crueles. Para ello, deberán acreditarse las circunstancias de la conducta, el daño ocasionado y la responsabilidad de la persona involucrada.",
    hypotheticalExample:
      "Vecinos denuncian que en un patio trasero permanece un perro de raza mediana en estado esquelético (costillas y columna completamente visibles), rodeado de excrementos acumulados, sin recipiente con agua y expuesto al sol directo. Al intervenir las autoridades, se constata deshidratación grave, anemia y parasitosis masiva por meses de abandono alimentario.",
  },
  {
    key: "explotacion-animal",
    mainType: "MALTRATO",
    title: "Explotación animal",
    definition:
      "La explotación animal es la utilización abusiva, perjudicial o desproporcionada de los animales por parte del ser humano para obtener un beneficio económico, laboral, recreativo o comercial, sometiéndolos a esfuerzos físicos excesivos, peleas, cautiverio cruel, sobreproducción o prácticas que vulneran su salud, integridad física, bienestar y comportamiento natural.",
    crimeAnalysis:
      "Art. 350 bis del Código Penal: Cuando la explotación animal se realiza con ensañamiento o por motivos fútiles y ocasiona sufrimiento grave acompañado de un daño que provoca la pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano, podría configurarse el delito de tratos crueles. Asimismo, el uso de animales para cualquier práctica sexual está expresamente contemplado en este artículo.",
    hypotheticalExample:
      "En operativos realizados por FELCDA y organizaciones protectoras en departamentos como Santa Cruz y Cochabamba, se intervinieron inmuebles donde se organizaban peleas clandestinas de perros con apuestas. Se hallaron canes con cicatrices antiguas, heridas abiertas, fracturas sin tratar, cintas de correr modificadas y fármacos utilizados para forzar su resistencia en el combate.",
  },
  {
    key: "maltrato-por-confinamiento",
    mainType: "MALTRATO",
    title: "Maltrato por confinamiento",
    definition:
      "El maltrato por confinamiento consiste en mantener a uno o varios animales encerrados, atados o restringidos en espacios reducidos, insalubres, hacinados o carentes de condiciones ambientales y etológicas adecuadas, impidiendo su libre desplazamiento, ejercicio, descanso digno y comportamiento natural, lo que provoca deterioro físico, dolor, estrés crónico y sufrimiento innecesario.",
    crimeAnalysis:
      "Art. 350 bis del Código Penal: Cuando el confinamiento de un animal se realiza con ensañamiento o por motivos fútiles y ocasiona sufrimiento grave junto con un daño que provoca la pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano, podría configurarse el delito de tratos crueles. Para ello, deberán acreditarse las condiciones del encierro, el sufrimiento ocasionado, el daño producido y las circunstancias en las que actuó el responsable.",
    hypotheticalExample:
      "Hacinamiento en criadero clandestino: En un inmueble urbano se encuentran más de veinte perros de raza pequeña encerrados en jaulas apiladas dentro de una habitación sin ventilación, rodeados de excrementos, sin agua limpia y con infecciones oculares y cutáneas generalizadas debido al contacto permanente con sus desechos.",
  },
  {
    key: "biocidio-por-ensanamiento",
    mainType: "BIOCIDIO",
    title: "Biocidio por ensañamiento",
    definition:
      "El biocidio por ensañamiento es el acto mediante el cual una persona provoca intencionalmente la muerte de un animal, aumentando deliberada e innecesariamente su dolor, sufrimiento o agonía antes de causarle la muerte. Comprende aquellas conductas en las que el autor emplea medios o procedimientos crueles que incrementan el padecimiento del animal, sometiéndolo a tormentos físicos o sufrimientos innecesarios antes de su fallecimiento.",
    crimeAnalysis:
      "Art. 350 ter del Código Penal: Se configura el delito de biocidio cuando una persona causa intencionalmente la muerte de un animal mediante ensañamiento, es decir, cuando incrementa deliberadamente su sufrimiento o agonía antes de provocarle la muerte. Esto puede evidenciarse mediante actos de tortura, golpes reiterados, quemaduras, mutilaciones u otros procedimientos crueles que prolonguen innecesariamente su padecimiento. Para establecer la responsabilidad penal deben acreditarse la muerte del animal, la intervención del autor y las circunstancias que demuestren el ensañamiento.",
    hypotheticalExample:
      "Una persona captura a un gato callejero que ingresó a su patio, lo golpea repetidamente, le provoca múltiples fracturas y lo somete a diversos actos de tortura antes de causarle la muerte. La conducta podría constituir biocidio por ensañamiento, debido al sufrimiento deliberadamente incrementado antes del fallecimiento del animal.",
  },
  {
    key: "biocidio-por-motivos-futiles",
    mainType: "BIOCIDIO",
    title: "Biocidio por motivos fútiles",
    definition:
      "El biocidio por motivos fútiles es el acto mediante el cual una persona provoca intencionalmente la muerte de un animal por razones insignificantes, triviales, caprichosas o carentes de justificación razonable, cuya naturaleza resulta manifiestamente desproporcionada frente a la decisión de quitarle la vida. Estos motivos pueden estar relacionados con molestias menores, intolerancia, venganza, diversión o simple desprecio hacia la vida del animal.",
    crimeAnalysis:
      "Art. 350 ter del Código Penal: Se configura el delito de biocidio cuando una persona causa intencionalmente la muerte de un animal por motivos fútiles, es decir, por razones triviales, caprichosas o insignificantes que no justifican la privación de su vida. Para establecer esta circunstancia deben analizarse los motivos que impulsaron al autor, las circunstancias en las que ocurrió el hecho y los elementos probatorios que permitan demostrar que la muerte fue provocada deliberadamente por una razón fútil.",
    hypotheticalExample:
      "Un vecino coloca alimentos mezclados con sustancias tóxicas en la vía pública para matar a los perros comunitarios de su barrio, únicamente porque le molestan sus ladridos durante la noche. Si se demuestra que actuó deliberadamente para provocar la muerte de los animales por esa razón trivial, su conducta podría constituir biocidio por motivos fútiles.",
  },
  {
    key: "biocidio-multiple",
    mainType: "BIOCIDIO",
    title: "Biocidio múltiple",
    definition:
      "El biocidio múltiple es la conducta mediante la cual una persona provoca intencionalmente la muerte de dos o más animales, concurriendo las condiciones establecidas para el delito de biocidio. Esta modalidad comprende tanto la muerte de varios animales en un mismo hecho como aquella que se produce mediante acciones diferenciadas, siempre que se acrediten los elementos del tipo penal. La pluralidad de animales afectados constituye una circunstancia que agrava la sanción penal.",
    crimeAnalysis:
      "Art. 350 ter del Código Penal, parágrafos I y II: Se configura el delito de biocidio cuando una persona provoca intencionalmente la muerte de dos o más animales con ensañamiento o por motivos fútiles. Conforme al parágrafo II, cuando se mata a más de un animal, la sanción se agrava en un tercio de la pena máxima. Para establecer esta circunstancia deben acreditarse la muerte de los animales, la intervención del autor y la concurrencia de ensañamiento o motivos fútiles.",
    hypotheticalExample:
      "Una persona decide deshacerse de cinco cachorros recién nacidos porque no quiere hacerse cargo de ellos y, por ese motivo, los introduce en una bolsa cerrada y los abandona en un lugar donde mueren por asfixia. Si se acredita que provocó deliberadamente sus muertes por ese motivo fútil, la conducta podría constituir biocidio, con la agravante de haberse ocasionado la muerte de más de un animal.",
  },
  {
    key: "biocidio-como-consecuencia-del-maltrato",
    mainType: "BIOCIDIO",
    title: "Biocidio como consecuencia del maltrato",
    definition:
      "El biocidio como consecuencia del maltrato se refiere a la muerte de un animal como resultado de actos previos o continuados de violencia, agresión o tratos crueles realizados por una persona. Se presenta cuando las lesiones, los daños físicos o el sufrimiento extremo provocado mediante el maltrato ocasionan finalmente el fallecimiento del animal, existiendo una relación causal entre la conducta del responsable y el resultado mortal.",
    crimeAnalysis:
      "Art. 350 bis, parágrafo III, del Código Penal: Cuando una persona somete a un animal a tratos crueles y, como consecuencia directa de esa conducta, provoca su muerte, la pena correspondiente al delito de tratos crueles se agrava en un tercio de la pena máxima. Si, además, se acredita que la muerte fue causada con ensañamiento o por motivos fútiles, deberá analizarse la configuración del delito de biocidio previsto en el artículo 350 ter. Para ello, es necesario demostrar la conducta del responsable, el fallecimiento del animal y la relación causal entre el maltrato y la muerte, así como las circunstancias exigidas por el tipo penal correspondiente.",
    hypotheticalExample:
      "Una persona golpea repetidamente con un palo y propina patadas a un perro porque este rompió una bolsa de basura. El animal queda gravemente herido, pero su responsable lo deja agonizando sin proporcionarle atención veterinaria. Al día siguiente, el perro fallece debido a una hemorragia interna y ruptura hepática ocasionadas por las agresiones. El hecho podría dar lugar a una investigación por tratos crueles con resultado de muerte y, si se acreditan los elementos correspondientes, por biocidio.",
  },
  {
    key: "biocidio-por-crueldad",
    mainType: "BIOCIDIO",
    title: "Biocidio por crueldad",
    definition:
      "El biocidio por crueldad es la conducta mediante la cual una persona provoca intencionalmente la muerte de un animal mediante actos de violencia, tortura o procedimientos crueles que ocasionan sufrimiento innecesario. Puede comprender situaciones en las que el autor actúa con ensañamiento, aumentando deliberadamente el dolor o la agonía del animal, o por motivos fútiles, cuando la decisión de quitarle la vida responde a razones triviales, caprichosas o injustificadas.",
    crimeAnalysis:
      "Art. 350 ter del Código Penal: Se configura el delito de biocidio cuando una persona provoca intencionalmente la muerte de un animal mediante ensañamiento o por motivos fútiles. La crueldad empleada para ocasionar el fallecimiento puede constituir un elemento para demostrar el ensañamiento cuando se acredita que el autor incrementó deliberadamente el sufrimiento del animal antes de causarle la muerte. Asimismo, cuando la muerte responde a razones insignificantes o injustificadas, puede configurarse la modalidad de biocidio por motivos fútiles. Por tanto, deben acreditarse la muerte del animal, la intervención del autor y la concurrencia de al menos una de estas circunstancias.",
    hypotheticalExample:
      "Una persona arroja alimentos mezclados con sustancias tóxicas en un parque para eliminar a los perros y gatos comunitarios porque le molestan sus ladridos y su presencia. Varios animales consumen el alimento y fallecen a consecuencia de la intoxicación. Si se demuestra que el responsable provocó deliberadamente sus muertes por esa razón trivial, podría configurarse el delito de biocidio por motivos fútiles, con la agravante de haberse causado la muerte de más de un animal.",
  },
] as const;

function normalizeSubtypeKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const SHEET_BY_NORMALIZED_SUBTYPE: ReadonlyMap<string, OffenseSheet> = new Map(
  [
    ["maltrato fisico", OFFENSE_SHEETS[0]],
    ["maltrato psicologico", OFFENSE_SHEETS[1]],
    ["maltrato por negligencia", OFFENSE_SHEETS[2]],
    ["explotacion animal", OFFENSE_SHEETS[3]],
    ["explotacion", OFFENSE_SHEETS[3]],
    ["maltrato por confinamiento", OFFENSE_SHEETS[4]],
    ["biocidio por ensanamiento", OFFENSE_SHEETS[5]],
    ["biocidio por motivos futiles", OFFENSE_SHEETS[6]],
    ["biocidio multiple", OFFENSE_SHEETS[7]],
    ["biocidio multiple (varios animales)", OFFENSE_SHEETS[7]],
    ["biocidio como consecuencia del maltrato", OFFENSE_SHEETS[8]],
    ["biocidio como consecuencia de maltrato", OFFENSE_SHEETS[8]],
    ["biocidio por crueldad", OFFENSE_SHEETS[9]],
  ],
);

export function findOffenseSheet(subtypeName: string | null | undefined): OffenseSheet | null {
  if (!subtypeName) {
    return null;
  }
  return SHEET_BY_NORMALIZED_SUBTYPE.get(normalizeSubtypeKey(subtypeName)) ?? null;
}
