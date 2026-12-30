"""Offense category catalog constants, seeding, and lookup helpers."""

import sqlalchemy as sa
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.modules.complaints.models import Complaint, OffenseCategory, OffenseMainType

_CPE_ARTS_33_34_STANDARD = (
    "Constitución Política del Estado — Artículos 33 y 34: El artículo 33 reconoce el derecho a "
    "un medio ambiente saludable, protegido y equilibrado, incluyendo el desarrollo de otros seres "
    "vivos; el artículo 34 faculta a cualquier persona a ejercer acciones legales en defensa del "
    "medio ambiente."
)

_MALTRATO_FISICO_LEGAL_BASIS = (
    "Constitución Política del Estado — Artículos 33 y 34: El artículo 33 reconoce el derecho a "
    "un medio ambiente saludable, protegido y equilibrado, cuyo ejercicio debe permitir el "
    "desarrollo de otros seres vivos. El artículo 34 faculta a cualquier persona a ejercer "
    "acciones legales en defensa del medio ambiente.\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece el marco normativo para proteger a los animales "
    "contra actos de violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su "
    "derecho a ser protegidos contra todo tipo de violencia, maltrato y crueldad; y el artículo "
    "5, parágrafo I, inciso a), establece la obligación de evitar causarles o permitirles "
    "sufrimientos innecesarios.\n\n"
    "Código Penal — Artículo 350 bis (Tratos crueles): Sanciona a quien ocasione, con "
    "ensañamiento o por motivos fútiles, sufrimiento grave y daño que provoque la pérdida total "
    "o parcial de un sentido, de parte de la fisonomía o de un órgano de un animal."
)

_MALTRATO_PSICOLOGICO_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece la protección de los animales contra actos de "
    "violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su derecho a ser "
    "protegidos contra toda forma de violencia, maltrato y crueldad; y el artículo 5, parágrafo "
    "I, inciso a), establece la obligación de evitar causarles o permitirles sufrimientos "
    "innecesarios.\n\n"
    "Código Penal — Artículo 350 bis (Tratos crueles): Puede resultar aplicable cuando las "
    "conductas que provocan sufrimiento psicológico concurren con ensañamiento o motivos fútiles "
    "y ocasionan sufrimiento grave y el daño específico exigido por la norma, consistente en la "
    "pérdida total o parcial de un sentido, de parte de la fisonomía o de un órgano del animal."
)

_MALTRATO_NEGLIGENCIA_LEGAL_BASIS = (
    "Constitución Política del Estado — Artículos 33 y 34: El artículo 33 reconoce el derecho a "
    "un medio ambiente saludable, protegido y equilibrado, que comprende el desarrollo de otros "
    "seres vivos; el artículo 34 faculta a cualquier persona a ejercer acciones legales en defensa "
    "del medio ambiente.\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 3, inciso d), reconoce el derecho de los animales a ser "
    "auxiliados y atendidos. Asimismo, el artículo 5, parágrafo I, inciso a), obliga a evitar "
    "causarles o permitirles sufrimientos innecesarios; y el parágrafo II, incisos b), c) y e), "
    "establece para los dueños o encargados la obligación de proporcionar atención "
    "médico-veterinaria adecuada y oportuna, alimentación, abrigo necesario y abstenerse de "
    "abandonarlos.\n\n"
    "Código Penal — Artículo 350 bis (Tratos crueles): Podría aplicarse cuando la omisión de "
    "cuidados, realizada con ensañamiento o por motivos fútiles, ocasiona sufrimiento grave y un "
    "daño que provoca la pérdida total o parcial de un sentido, de parte de la fisonomía o de un "
    "órgano del animal, siempre que se acrediten los elementos exigidos por la norma."
)

_EXPLOTACION_ANIMAL_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece la protección contra actos de violencia, crueldad y "
    "maltrato; el artículo 5, parágrafo I, inciso a), obliga a evitar sufrimientos innecesarios; "
    "y el artículo 6, incisos c) y d), prohíbe someter a los animales a trabajos que superen su "
    "resistencia o capacidad hasta causarles enfermedades o la muerte, así como trasladarlos "
    "mediante procedimientos que impliquen crueldad, malos tratos, fatiga o falta de descanso."
    "\n\n"
    "Código Penal — Artículo 350 bis (Tratos crueles): Sanciona las conductas de explotación "
    "que, realizadas con ensañamiento o por motivos fútiles, ocasionen sufrimiento grave y un "
    "daño que provoque la pérdida total o parcial de un sentido, de parte de la fisonomía o de "
    "un órgano. Asimismo, contempla el uso de animales para cualquier práctica sexual."
)

_MALTRATO_CONFINAMIENTO_LEGAL_BASIS = (
    "Constitución Política del Estado — Artículos 33 y 34: El artículo 33 reconoce el derecho a "
    "un medio ambiente saludable, protegido y equilibrado, cuyo ejercicio debe permitir el "
    "desarrollo de otros seres vivos; el artículo 34 faculta a cualquier persona a ejercer "
    "acciones legales en defensa del medio ambiente.\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 3, incisos b), c) y d), reconoce el derecho de los animales a un "
    "ambiente saludable y protegido, a recibir protección contra la violencia, el maltrato y la "
    "crueldad, y a ser auxiliados y atendidos. Asimismo, el artículo 5, parágrafo I, inciso a), "
    "establece la obligación de evitar causarles o permitirles sufrimientos innecesarios; y el "
    "parágrafo II, incisos b), c) y e), establece obligaciones de cuidado, alimentación, abrigo "
    "y no abandono.\n\n"
    "Código Penal — Artículo 350 bis (Tratos crueles): Puede configurarse cuando el "
    "confinamiento, realizado con ensañamiento o por motivos fútiles, ocasiona sufrimiento grave "
    "y un daño que provoca la pérdida total o parcial de un sentido, de parte de la fisonomía o "
    "de un órgano del animal."
)

_BIOCIDIO_ENSANAMIENTO_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece el marco normativo para la defensa de los animales "
    "contra actos de violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su "
    "derecho a ser protegidos contra estas conductas; y el artículo 5, parágrafo I, inciso a), "
    "obliga a evitar causarles o permitirles sufrimientos innecesarios.\n\n"
    "Código Penal — Artículo 350 ter (Biocidio): Sanciona con privación de libertad de dos (2) "
    "a cinco (5) años y multa de treinta (30) a ciento ochenta (180) días a quien matare a un "
    "animal con ensañamiento o por motivos fútiles. El ensañamiento constituye una de las "
    "circunstancias expresamente previstas para la configuración de este delito."
)

_BIOCIDIO_FUTILES_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece la protección de los animales contra actos de "
    "violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su derecho a ser "
    "protegidos contra estas conductas; y el artículo 5, parágrafo I, inciso a), establece la "
    "obligación de evitar causarles o permitirles sufrimientos innecesarios.\n\n"
    "Código Penal — Artículo 350 ter (Biocidio): Sanciona con privación de libertad de dos (2) "
    "a cinco (5) años y multa de treinta (30) a ciento ochenta (180) días a quien matare a un "
    "animal con ensañamiento o por motivos fútiles. Esta última circunstancia comprende la "
    "muerte provocada por razones triviales, caprichosas o insignificantes, cuya existencia "
    "deberá acreditarse en cada caso concreto."
)

_BIOCIDIO_MULTIPLE_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece el marco normativo de protección de los animales "
    "contra actos de violencia, crueldad y maltrato; y el artículo 3, inciso c), reconoce su "
    "derecho a ser protegidos contra estas conductas.\n\n"
    "Código Penal — Artículo 350 ter, parágrafos I y II (Biocidio): El parágrafo I sanciona a "
    "quien matare a un animal con ensañamiento o por motivos fútiles, con privación de libertad "
    "de dos (2) a cinco (5) años y multa de treinta (30) a ciento ochenta (180) días. El "
    "parágrafo II establece que la sanción será agravada en un tercio de la pena máxima cuando "
    "se mate a más de un animal."
)

_BIOCIDIO_CONSECUENCIA_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece la protección de los animales contra actos de "
    "violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su derecho a ser "
    "protegidos contra estas conductas; y el artículo 5, parágrafo I, inciso a), establece la "
    "obligación de evitar causarles o permitirles sufrimientos innecesarios.\n\n"
    "Código Penal — Artículo 350 bis, parágrafo III (Tratos crueles): Establece que la pena será "
    "agravada en un tercio de la pena máxima cuando, como producto del trato cruel, se ocasione "
    "la muerte del animal.\n\n"
    "Código Penal — Artículo 350 ter (Biocidio): También deberá considerarse cuando la muerte "
    "del animal sea provocada con ensañamiento o por motivos fútiles, debiendo acreditarse los "
    "elementos propios de este delito."
)

_BIOCIDIO_CRUELDAD_LEGAL_BASIS = (
    f"{_CPE_ARTS_33_34_STANDARD}\n\n"
    "Ley N.º 700, «Para la defensa de los animales contra actos de crueldad y maltrato» (1 de "
    "junio de 2015): El artículo 1 establece el marco normativo para la defensa de los animales "
    "contra actos de violencia, crueldad y maltrato; el artículo 3, inciso c), reconoce su "
    "derecho a ser protegidos contra estas conductas; y el artículo 5, parágrafo I, inciso a), "
    "establece la obligación de evitar causarles o permitirles sufrimientos innecesarios.\n\n"
    "Código Penal — Artículo 350 ter (Biocidio): Sanciona a quien matare a un animal con "
    "ensañamiento o por motivos fútiles, estableciendo una pena de dos (2) a cinco (5) años de "
    "privación de libertad y multa de treinta (30) a ciento ochenta (180) días. La crueldad "
    "ejercida para provocar la muerte podrá ser relevante para demostrar el ensañamiento, "
    "siempre que se acrediten las circunstancias que lo configuran."
)

DEFAULT_OFFENSE_CATEGORIES: tuple[tuple[OffenseMainType, str, str], ...] = (
    (OffenseMainType.MALTRATO, "Maltrato físico", _MALTRATO_FISICO_LEGAL_BASIS),
    (OffenseMainType.MALTRATO, "Maltrato psicológico", _MALTRATO_PSICOLOGICO_LEGAL_BASIS),
    (OffenseMainType.MALTRATO, "Maltrato por negligencia", _MALTRATO_NEGLIGENCIA_LEGAL_BASIS),
    (OffenseMainType.MALTRATO, "Explotación animal", _EXPLOTACION_ANIMAL_LEGAL_BASIS),
    (OffenseMainType.MALTRATO, "Maltrato por confinamiento", _MALTRATO_CONFINAMIENTO_LEGAL_BASIS),
    (OffenseMainType.BIOCIDIO, "Biocidio por ensañamiento", _BIOCIDIO_ENSANAMIENTO_LEGAL_BASIS),
    (OffenseMainType.BIOCIDIO, "Biocidio por motivos fútiles", _BIOCIDIO_FUTILES_LEGAL_BASIS),
    (
        OffenseMainType.BIOCIDIO,
        "Biocidio múltiple (varios animales)",
        _BIOCIDIO_MULTIPLE_LEGAL_BASIS,
    ),
    (
        OffenseMainType.BIOCIDIO,
        "Biocidio como consecuencia de maltrato",
        _BIOCIDIO_CONSECUENCIA_LEGAL_BASIS,
    ),
    (OffenseMainType.BIOCIDIO, "Biocidio por crueldad", _BIOCIDIO_CRUELDAD_LEGAL_BASIS),
)

_ACTIVE_SUBTYPE_NAMES: tuple[str, ...] = tuple(
    subtype_name for _, subtype_name, _ in DEFAULT_OFFENSE_CATEGORIES
)

_DEPRECATED_SUBTYPE_NAMES: tuple[str, ...] = (
    "Abandono",
    "Maltrato sanitario (falta de atención médica)",
    "Maltrato sexual",
)


def ensure_offense_categories_seeded(session: Session, *, commit: bool = True) -> None:
    """Idempotently seed the 10 statutory Maltrato and Biocidio offense modalities."""
    categories = list(session.exec(select(OffenseCategory)).all())
    by_name = {cat.subtype_name: cat for cat in categories}
    mutated = False

    legacy_exploitation = by_name.get("Explotación")
    if legacy_exploitation is not None and "Explotación animal" not in by_name:
        legacy_exploitation.subtype_name = "Explotación animal"
        session.add(legacy_exploitation)
        by_name["Explotación animal"] = legacy_exploitation
        del by_name["Explotación"]
        mutated = True

    for deprecated_name in _DEPRECATED_SUBTYPE_NAMES:
        deprecated_cat = by_name.get(deprecated_name)
        if deprecated_cat is None or deprecated_cat.id is None:
            continue
        has_complaints = session.exec(
            select(Complaint.id).where(Complaint.offense_category_id == deprecated_cat.id).limit(1)
        ).first()
        if has_complaints is None:
            session.delete(deprecated_cat)
            del by_name[deprecated_name]
            mutated = True

    for _main_type, subtype_name, legal_basis in DEFAULT_OFFENSE_CATEGORIES:
        existing = by_name.get(subtype_name)
        if existing is not None and existing.legal_basis != legal_basis:
            existing.legal_basis = legal_basis
            session.add(existing)
            mutated = True

    missing = [
        OffenseCategory(main_type=main_type, subtype_name=subtype_name, legal_basis=legal_basis)
        for main_type, subtype_name, legal_basis in DEFAULT_OFFENSE_CATEGORIES
        if subtype_name not in by_name
    ]
    if missing:
        session.add_all(missing)
        mutated = True

    if not mutated:
        return

    if not commit:
        session.flush()
        return

    try:
        session.commit()
    except IntegrityError:
        session.rollback()


def list_offense_categories(
    *,
    session: Session,
    main_type: OffenseMainType | None = None,
) -> list[OffenseCategory]:
    """Return active legal offense categories optionally filtered by main_type (read-only)."""
    stmt = select(OffenseCategory).where(
        OffenseCategory.subtype_name.in_(_ACTIVE_SUBTYPE_NAMES)  # type: ignore[attr-defined]
    )
    if main_type is not None:
        stmt = stmt.where(OffenseCategory.main_type == main_type)
    stmt = stmt.order_by(sa.asc(OffenseCategory.id))  # type: ignore[arg-type]
    return list(session.exec(stmt).all())


def _get_category_or_404(
    session: Session,
    category_id: int,
    *,
    require_active: bool = False,
) -> OffenseCategory:
    category = session.get(OffenseCategory, category_id)
    if category is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Offense category not found.",
        )
    if require_active and category.subtype_name not in _ACTIVE_SUBTYPE_NAMES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Selected offense category is no longer active.",
        )
    return category
