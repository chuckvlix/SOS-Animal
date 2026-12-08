"""Business logic for complaints draft/submit lifecycle, immutability, and PDF rendering."""

import base64
import logging
import re
import textwrap
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path

import sqlalchemy as sa
from fastapi import HTTPException, status
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import selectinload
from sqlmodel import Session, select

from app.core.config import get_settings
from app.core.database import build_like_search_pattern, utc_now
from app.core.storage import (
    MIME_TO_EXTENSION,
    PresignedDownloadResult,
    S3ClientProtocol,
    S3DocumentClientProtocol,
    UploadValidationError,
    delete_storage_object,
    fetch_evidence_bytes,
    generate_presigned_download,
    resolve_attached_evidence_key,
    upload_document_bytes,
    upload_evidence_bytes,
    validate_and_normalize_evidence_image,
    validate_upload_metadata,
    verify_evidence_object,
)
from app.modules.auth.models import User, UserRole
from app.modules.complaints.models import (
    Complaint,
    ComplaintEvidence,
    ComplaintStatus,
    EvidenceType,
    OffenseCategory,
    OffenseMainType,
    TargetAuthority,
)
from app.modules.complaints.schemas import (
    DEFAULT_ACCUSED_NAME,
    TRACKING_CODE_PATTERN,
    AccusedParty,
    ComplaintCategoryStat,
    ComplaintCreateRequest,
    ComplaintEvidenceCreateRequest,
    ComplaintStatsRead,
    ComplaintUpdateRequest,
    ComplaintWitness,
)

logger = logging.getLogger(__name__)

_TEMPLATES_DIR = Path(__file__).resolve().parents[2] / "templates"
_JINJA_ENV = Environment(
    loader=FileSystemLoader(str(_TEMPLATES_DIR)),
    autoescape=select_autoescape(["html", "xml"]),
)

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

MIN_PHOTOS_PER_COMPLAINT = 0
MAX_PHOTOS_PER_COMPLAINT = 3

_EVIDENCE_ALLOWED_MIMES: dict[EvidenceType, frozenset[str]] = {
    EvidenceType.FOTO: frozenset({"image/jpeg", "image/png", "image/webp"}),
}

_INSTITUTIONAL_ROLES: frozenset[UserRole] = frozenset({UserRole.ADMIN})

_TARGET_AUTHORITY_RECIPIENTS: dict[TargetAuthority, str] = {
    TargetAuthority.FISCALIA: "SEÑOR FISCAL DE MATERIA DE TURNO DE LA CAPITAL",
    TargetAuthority.FELCDA: (
        "SEÑOR COMANDANTE DE LA FUERZA ESPECIAL DE LUCHA CONTRA LOS DELITOS AMBIENTALES (FELCDA)"
    ),
}
_PENDING_AUTHORITY_RECIPIENT = (
    "SEÑOR FISCAL DE MATERIA DE TURNO DE LA CAPITAL / "
    "SEÑOR COMANDANTE DE LA FUERZA ESPECIAL DE LUCHA CONTRA LOS DELITOS AMBIENTALES (FELCDA)"
)
_BOLIVIA_TZ = timezone(timedelta(hours=-4))
_SPANISH_MONTHS: tuple[str, ...] = (
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
)
_CI_EXT_RE = re.compile(r"^(.*?)\s*[-\s]+(CH|PO|LP|SC|CB|OR|TJ|BE|PD)$", re.IGNORECASE)

_ALLOWED_DATA_IMAGE_PREFIXES: tuple[str, ...] = (
    "data:image/jpeg;base64,",
    "data:image/png;base64,",
    "data:image/webp;base64,",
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


def _get_complaint_or_404(
    session: Session,
    complaint_id: uuid.UUID,
    *,
    lock_for_update: bool = False,
) -> Complaint:
    stmt = (
        select(Complaint)
        .where(Complaint.id == complaint_id)
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
    )
    if lock_for_update:
        stmt = stmt.with_for_update()
    complaint = session.exec(stmt).first()
    if complaint is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint not found.",
        )
    return complaint


def _ensure_complaint_owner(complaint: Complaint, current_user: User) -> None:
    if complaint.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to modify this complaint.",
        )


def _ensure_complaint_read_access(complaint: Complaint, current_user: User) -> None:
    is_owner = complaint.user_id == current_user.id
    if is_owner:
        return
    if current_user.role in _INSTITUTIONAL_ROLES and complaint.is_immutable:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to access this complaint.",
    )


def _ensure_mutable_draft(complaint: Complaint) -> None:
    if complaint.is_immutable or complaint.status != ComplaintStatus.BORRADOR:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Submitted complaints are immutable and cannot be modified or deleted.",
        )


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


def _format_party_full_name(first_name: str, last_name: str | None) -> str:
    clean_first = first_name.strip()
    clean_last = (last_name or "").strip()
    return f"{clean_first} {clean_last}".strip() if clean_last else clean_first


def _derive_legacy_accused_fields(
    accused_parties: list[dict[str, str | None]],
) -> tuple[str, str | None]:
    if not accused_parties:
        return DEFAULT_ACCUSED_NAME, None
    names = [
        _format_party_full_name(
            str(item.get("first_name") or ""),
            item.get("last_name"),
        )
        for item in accused_parties
    ]
    joined_names = "; ".join(name for name in names if name) or DEFAULT_ACCUSED_NAME
    if len(joined_names) > 200:
        joined_names = joined_names[:197].rstrip() + "..."
    first_address = next(
        (
            str(item["address"]).strip()
            for item in accused_parties
            if item.get("address") and str(item["address"]).strip()
        ),
        None,
    )
    return joined_names, first_address


def _serialize_accused_parties(items: list[AccusedParty]) -> list[dict[str, str | None]]:
    return [item.model_dump() for item in items]


def _serialize_witnesses(items: list[ComplaintWitness]) -> list[dict[str, str]]:
    return [item.model_dump() for item in items]


def _resolve_accused_parties_for_render(complaint: Complaint) -> list[dict[str, str | None]]:
    raw_parties = getattr(complaint, "accused_parties", None) or []
    resolved: list[dict[str, str | None]] = []
    for item in raw_parties:
        first_name = str(item.get("first_name") or "").strip()
        last_name_raw = item.get("last_name")
        last_name = str(last_name_raw).strip() if last_name_raw else None
        address_raw = item.get("address")
        address = str(address_raw).strip() if address_raw else None
        full_name = _format_party_full_name(first_name, last_name)
        if full_name:
            resolved.append({"full_name": full_name, "address": address})
    if not resolved and complaint.accused_name and complaint.accused_name != DEFAULT_ACCUSED_NAME:
        resolved.append(
            {
                "full_name": complaint.accused_name,
                "address": complaint.accused_address,
            }
        )
    return resolved


def _resolve_witnesses_for_render(complaint: Complaint) -> list[dict[str, str]]:
    raw_witnesses = getattr(complaint, "witnesses", None) or []
    resolved: list[dict[str, str]] = []
    for item in raw_witnesses:
        full_name = _format_party_full_name(
            str(item.get("first_name") or ""),
            item.get("last_name"),
        )
        if full_name:
            resolved.append({"full_name": full_name})
    return resolved


def create_draft_complaint(
    *,
    session: Session,
    current_user: User,
    payload: ComplaintCreateRequest,
) -> Complaint:
    """Create a mutable BORRADOR complaint for the authenticated citizen."""
    _get_category_or_404(session, payload.offense_category_id, require_active=True)
    serialized_accused = _serialize_accused_parties(payload.accused_parties)
    serialized_witnesses = _serialize_witnesses(payload.witnesses)
    if serialized_accused:
        accused_name, accused_address = _derive_legacy_accused_fields(serialized_accused)
    else:
        accused_name = payload.accused_name
        accused_address = payload.accused_address

    complaint = Complaint(
        user_id=current_user.id,
        offense_category_id=payload.offense_category_id,
        incident_date=payload.incident_date,
        incident_address=payload.incident_address,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accused_name=accused_name,
        accused_address=accused_address,
        accused_parties=serialized_accused,
        witnesses=serialized_witnesses,
        target_authority=payload.target_authority,
        animal_description=payload.animal_description,
        description=payload.description,
        status=ComplaintStatus.BORRADOR,
        is_immutable=False,
    )
    session.add(complaint)
    session.commit()
    return _get_complaint_or_404(session, complaint.id)


def list_user_complaints(
    *,
    session: Session,
    current_user: User,
    limit: int = 50,
    offset: int = 0,
) -> list[Complaint]:
    """List complaints created by the authenticated citizen, newest first."""
    stmt = (
        select(Complaint)
        .where(Complaint.user_id == current_user.id)
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
        .order_by(sa.desc(Complaint.created_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    return list(session.exec(stmt).all())


def get_complaint_detail(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
) -> Complaint:
    """Return complaint details for its owner or institutional managers (if submitted)."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_read_access(complaint, current_user)
    return complaint


def update_draft_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    payload: ComplaintUpdateRequest,
) -> Complaint:
    """Update a mutable BORRADOR complaint; reject immutable complaints with HTTP 409."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    if (
        "offense_category_id" in payload.model_fields_set
        and payload.offense_category_id is not None
    ):
        _get_category_or_404(session, payload.offense_category_id, require_active=True)

    updates: dict[str, object] = {}
    for field_name in payload.model_fields_set:
        if field_name == "accused_parties" and payload.accused_parties is not None:
            updates["accused_parties"] = _serialize_accused_parties(payload.accused_parties)
        elif field_name == "witnesses" and payload.witnesses is not None:
            updates["witnesses"] = _serialize_witnesses(payload.witnesses)
        else:
            updates[field_name] = getattr(payload, field_name)

    if "accused_parties" in updates:
        parties_list = updates["accused_parties"]
        assert isinstance(parties_list, list)
        if parties_list:
            derived_name, derived_addr = _derive_legacy_accused_fields(parties_list)
            updates["accused_name"] = derived_name
            updates["accused_address"] = derived_addr
        else:
            if "accused_name" not in payload.model_fields_set:
                updates["accused_name"] = DEFAULT_ACCUSED_NAME
            if "accused_address" not in payload.model_fields_set:
                updates["accused_address"] = None
    update_result = session.execute(
        sa.update(Complaint)
        .where(
            Complaint.id == complaint.id,
            Complaint.is_immutable == sa.false(),
            Complaint.status == ComplaintStatus.BORRADOR,
        )
        .values(**updates)
        .execution_options(synchronize_session=False)
    )
    if update_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Complaint state changed concurrently; cannot update draft.",
        )
    session.commit()
    session.expire_all()
    return _get_complaint_or_404(session, complaint.id)


def _cleanup_evidence_objects(
    *,
    evidence_keys: list[str],
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Best-effort cleanup of MinIO evidence binaries after committed DB deletion."""
    if not evidence_keys:
        return
    bucket = get_settings().MINIO_BUCKET_EVIDENCES.strip()
    for object_key in evidence_keys:
        try:
            delete_storage_object(object_key=object_key, bucket=bucket, client=s3_client)
        except UploadValidationError as exc:
            logger.warning("Orphan evidence cleanup failed for %s: %s", object_key, exc)


def delete_draft_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Delete a mutable BORRADOR complaint and clean up attached MinIO evidence objects."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)
    evidence_keys = [item.object_key for item in complaint.evidences]

    session.execute(
        sa.delete(ComplaintEvidence).where(ComplaintEvidence.complaint_id == complaint.id)
    )
    delete_result = session.execute(
        sa.delete(Complaint).where(
            Complaint.id == complaint.id,
            Complaint.is_immutable == sa.false(),
            Complaint.status == ComplaintStatus.BORRADOR,
        )
    )
    if delete_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Complaint state changed concurrently; cannot delete draft.",
        )
    session.commit()
    _cleanup_evidence_objects(evidence_keys=evidence_keys, s3_client=s3_client)


def add_complaint_evidence(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    payload: ComplaintEvidenceCreateRequest,
    s3_client: S3DocumentClientProtocol,
) -> ComplaintEvidence:
    """Attach a verified uploaded MinIO photograph (max 3) to a mutable BORRADOR complaint."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    if len(complaint.evidences) >= MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"A maximum of {MAX_PHOTOS_PER_COMPLAINT} photographs can be attached "
                "to a complaint."
            ),
        )

    try:
        validate_upload_metadata(
            mime_type=payload.mime_type,
            file_size_bytes=payload.file_size_bytes,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    allowed_for_type = _EVIDENCE_ALLOWED_MIMES[payload.evidence_type]
    if payload.mime_type not in allowed_for_type:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"MIME type '{payload.mime_type}' does not match evidence type "
                f"'{payload.evidence_type.value}'."
            ),
        )

    expected_ext = MIME_TO_EXTENSION[payload.mime_type]
    if not payload.object_key.endswith(expected_ext):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"object_key extension must match '{expected_ext}' for '{payload.mime_type}'.",
        )

    try:
        same_ext_key = resolve_attached_evidence_key(payload.object_key)
        final_object_key = resolve_attached_evidence_key(
            payload.object_key,
            target_extension=".jpg",
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    duplicate = session.exec(
        select(ComplaintEvidence).where(
            ComplaintEvidence.object_key.in_(  # type: ignore[attr-defined]
                (payload.object_key, same_ext_key, final_object_key)
            )
        )
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        )

    try:
        verify_evidence_object(
            object_key=payload.object_key,
            expected_mime_type=payload.mime_type,
            expected_size_bytes=payload.file_size_bytes,
            client=s3_client,
        )
        raw_bytes = fetch_evidence_bytes(object_key=payload.object_key, client=s3_client)
        if len(raw_bytes) != payload.file_size_bytes:
            raise UploadValidationError(
                "Declared file_size_bytes does not match the uploaded object in storage.",
                status_code=422,
            )
        normalized_image = validate_and_normalize_evidence_image(
            raw_bytes=raw_bytes,
            expected_mime_type=payload.mime_type,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    locked_complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(locked_complaint, current_user)
    _ensure_mutable_draft(locked_complaint)

    existing_ids = session.exec(
        select(ComplaintEvidence.id).where(ComplaintEvidence.complaint_id == locked_complaint.id)
    ).all()
    if len(existing_ids) >= MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"A maximum of {MAX_PHOTOS_PER_COMPLAINT} photographs can be attached "
                "to a complaint."
            ),
        )

    duplicate = session.exec(
        select(ComplaintEvidence).where(
            ComplaintEvidence.object_key.in_(  # type: ignore[attr-defined]
                (payload.object_key, same_ext_key, final_object_key)
            )
        )
    ).first()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        )

    stored_new_object = final_object_key != payload.object_key
    try:
        upload_evidence_bytes(
            data=normalized_image.data,
            object_key=final_object_key,
            mime_type=normalized_image.mime_type,
            client=s3_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    evidence = ComplaintEvidence(
        complaint_id=locked_complaint.id,
        evidence_type=payload.evidence_type,
        object_key=final_object_key,
        mime_type=normalized_image.mime_type,
        file_size_bytes=len(normalized_image.data),
    )
    session.add(evidence)
    try:
        session.commit()
    except IntegrityError as exc:
        session.rollback()
        if stored_new_object:
            still_attached = session.exec(
                select(ComplaintEvidence.id).where(
                    ComplaintEvidence.object_key == final_object_key
                )
            ).first()
            if still_attached is None:
                _cleanup_evidence_objects(evidence_keys=[final_object_key], s3_client=s3_client)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Evidence object key is already attached to a complaint.",
        ) from exc
    except SQLAlchemyError as exc:
        session.rollback()
        if stored_new_object:
            _cleanup_evidence_objects(evidence_keys=[final_object_key], s3_client=s3_client)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to persist complaint evidence.",
        ) from exc

    if stored_new_object:
        _cleanup_evidence_objects(evidence_keys=[payload.object_key], s3_client=s3_client)

    session.refresh(evidence)
    return evidence


def delete_complaint_evidence(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    evidence_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> None:
    """Remove an evidence item from a mutable BORRADOR complaint and delete its S3 object."""
    complaint = _get_complaint_or_404(session, complaint_id, lock_for_update=True)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    evidence = session.get(ComplaintEvidence, evidence_id)
    if evidence is None or evidence.complaint_id != complaint.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint evidence not found.",
        )

    object_key = evidence.object_key
    mutable_parent_subquery = select(Complaint.id).where(
        Complaint.id == complaint.id,
        Complaint.is_immutable == sa.false(),
        Complaint.status == ComplaintStatus.BORRADOR,
    )
    delete_result = session.execute(
        sa.delete(ComplaintEvidence).where(
            ComplaintEvidence.id == evidence.id,
            ComplaintEvidence.complaint_id == complaint.id,
            ComplaintEvidence.complaint_id.in_(mutable_parent_subquery),
        )
    )
    if delete_result.rowcount != 1:
        session.rollback()
        latest = _get_complaint_or_404(session, complaint_id)
        _ensure_mutable_draft(latest)
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint evidence not found.",
        )

    session.commit()
    _cleanup_evidence_objects(evidence_keys=[object_key], s3_client=s3_client)


def _format_utc(value: datetime | None, fallback: str) -> str:
    if value is None:
        return fallback
    normalized = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return normalized.strftime("%Y-%m-%d %H:%M UTC")


def _format_utc_date(value: datetime | None, fallback: str) -> str:
    if value is None:
        return fallback
    normalized = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
    return normalized.strftime("%Y-%m-%d")


class _RestrictedURLFetcher:
    """Callable URL fetcher allowing only safe base64 image data URIs inside WeasyPrint."""

    _fail_on_errors: bool = False

    def __call__(
        self,
        url: str,
        timeout: int = 10,
        ssl_context: object | None = None,
    ) -> object:
        """Block external/local fetches while permitting embedded base64 photo data URIs."""
        if not url.startswith(_ALLOWED_DATA_IMAGE_PREFIXES):
            raise ValueError(f"External resource fetching is disabled: {url}")

        from weasyprint.urls import URLFetcher

        return URLFetcher(
            allowed_protocols={"data"},
            fail_on_errors=self._fail_on_errors,
        ).fetch(url)


_restricted_url_fetcher = _RestrictedURLFetcher()


def _escape_pdf_text(text: str) -> str:
    ascii_safe = text.encode("latin-1", "replace").decode("latin-1")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _wrap_pdf_lines(raw_lines: list[str], width: int = 84) -> list[str]:
    wrapped: list[str] = []
    for raw in raw_lines:
        for segment in raw.split("\n"):
            if not segment.strip():
                wrapped.append("")
            else:
                wrapped.extend(textwrap.wrap(segment, width=width) or [""])
    return wrapped


def _format_spanish_long_date(value: date | datetime | None, fallback: str = "") -> str:
    if value is None:
        return fallback
    if isinstance(value, datetime):
        normalized = value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
        local_date = normalized.astimezone(_BOLIVIA_TZ).date()
    else:
        local_date = value
    month_name = _SPANISH_MONTHS[local_date.month - 1]
    return f"{local_date.day} de {month_name} de {local_date.year}"


def _format_ci_display(ci_number: str | None) -> str:
    cleaned = (ci_number or "").strip()
    if not cleaned:
        return "No registrado"
    match = _CI_EXT_RE.fullmatch(cleaned)
    if match:
        number_part = match.group(1).strip()
        ext_part = match.group(2).upper()
        if number_part:
            return f"{number_part} - {ext_part}"
    return cleaned


def _resolve_offense_legal_labels(category: OffenseCategory) -> tuple[str, str]:
    if category.main_type == OffenseMainType.MALTRATO:
        return "TRATOS CRUELES", "Art. 350 bis"
    if "consecuencia" in category.subtype_name.lower():
        return "BIOCIDIO", "Art. 350 bis, parágrafo III, y Art. 350 ter"
    return "BIOCIDIO", "Art. 350 ter"


def _build_otrosies(
    *,
    complaint: Complaint,
    witnesses: list[dict[str, str]],
) -> list[dict[str, object]]:
    otrosies: list[dict[str, object]] = []
    if complaint.evidences:
        otrosies.append(
            {
                "number": len(otrosies) + 1,
                "kind": "EVIDENCE",
                "title": "PRUEBA DOCUMENTAL Y MATERIAL",
                "count": len(complaint.evidences),
            }
        )
    if witnesses:
        otrosies.append(
            {
                "number": len(otrosies) + 1,
                "kind": "WITNESSES",
                "title": "TESTIGOS",
                "items": witnesses,
            }
        )
    otrosies.append(
        {
            "number": len(otrosies) + 1,
            "kind": "AFFIDAVIT",
            "title": "DECLARACIÓN JURADA DE VERACIDAD",
        }
    )
    return otrosies


def _format_accused_petitorio_text(accused_parties: list[dict[str, str | None]]) -> str:
    if not accused_parties:
        return "autor o autores por identificar"
    names = [str(item["full_name"]).strip() for item in accused_parties if item.get("full_name")]
    if not names:
        return "autor o autores por identificar"
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f"{names[0]} y {names[1]}"
    return f"{', '.join(names[:-1])} y {names[-1]}"


def _build_minimal_pdf_bytes(
    *,
    tracking_code: str,
    owner: User,
    complaint: Complaint,
    category: OffenseCategory,
) -> bytes:
    """Generate a valid PDF fallback matching the formal complaint document layout."""
    _ = tracking_code  # Keep signature compatibility; tracking code is omitted from body.
    authority_header = (
        _TARGET_AUTHORITY_RECIPIENTS.get(complaint.target_authority)
        if complaint.target_authority is not None
        else None
    ) or _PENDING_AUTHORITY_RECIPIENT
    accused_parties = _resolve_accused_parties_for_render(complaint)
    witnesses = _resolve_witnesses_for_render(complaint)
    otrosies = _build_otrosies(complaint=complaint, witnesses=witnesses)
    offense_crime_label, penal_article_label = _resolve_offense_legal_labels(category)
    ci_display = _format_ci_display(owner.ci_number)
    incident_date_long = _format_spanish_long_date(complaint.incident_date)
    document_date_long = _format_spanish_long_date(complaint.submitted_at or utc_now())
    accused_petitorio_text = _format_accused_petitorio_text(accused_parties)
    otrosies_heading = "Otrosí. -" if len(otrosies) == 1 else "Otrosíes. -"

    raw_lines = [
        authority_header,
        f"Denuncia por {offense_crime_label}",
        otrosies_heading,
        (
            f"{owner.full_name}, mayor de edad, con cédula de identidad N° {ci_display}, "
            f"vecino(a) de esta ciudad, con domicilio real en {owner.address or 'No registrado'}, "
            "y hábil por derecho, presentándome ante su autoridad con respeto expongo y pido:"
        ),
        "I. RELACIÓN FÁCTICA. -",
        complaint.description,
        f"El hecho se produjo en fecha {incident_date_long} en {complaint.incident_address}.",
    ]
    if complaint.latitude is not None and complaint.longitude is not None:
        raw_lines.append(
            f"Coordenadas GPS de referencia: Latitud {complaint.latitude}, "
            f"Longitud {complaint.longitude}."
        )

    raw_lines.extend(
        [
            "II. ANIMAL(ES) AFECTADO(S). -",
            complaint.animal_description or "No especificado.",
            "III. PRESUNTO RESPONSABLE. -",
        ]
    )
    if accused_parties:
        for idx, person in enumerate(accused_parties, start=1):
            addr_part = (
                f", con domicilio en {person['address']}"
                if person.get("address")
                else ", con domicilio desconocido"
            )
            raw_lines.append(f"{idx}. {person['full_name']}{addr_part}.")
    else:
        raw_lines.append("Autor o autores por identificar.")

    raw_lines.append("IV. FUNDAMENTACIÓN LEGAL. -")
    raw_lines.extend(
        paragraph.strip() for paragraph in category.legal_basis.split("\n\n") if paragraph.strip()
    )

    raw_lines.extend(
        [
            "V. PETITORIO. -",
            (
                "Por lo expuesto y al amparo de los Arts. 284 y 285 del Código de Procedimiento "
                "Penal y del Art. 5, parágrafo I, inciso d, de la Ley N° 700, formulo DENUNCIA "
                f"en contra de {accused_petitorio_text} por el presunto delito de "
                f"{offense_crime_label}, tipificado y sancionado por el {penal_article_label} del "
                "Código Penal, solicitando a su autoridad admitir la presente denuncia y disponer "
                "el inicio de la investigación."
            ),
            "Justicia",
        ]
    )

    for otrosi in otrosies:
        kind = otrosi["kind"]
        num = otrosi["number"]
        title = otrosi["title"]
        if kind == "EVIDENCE":
            raw_lines.append(
                f"Otrosí {num} ({title}). - Me permito adjuntar {otrosi['count']} fotografía(s) "
                "del hecho descrito (ver Anexo Fotográfico)."
            )
        elif kind == "WITNESSES":
            raw_lines.append(
                f"Otrosí {num} ({title}). - Conforme a ley, ofrezco en calidad de testigo(s) a:"
            )
            witness_items = otrosi["items"]
            assert isinstance(witness_items, list)
            for witness in witness_items:
                raw_lines.append(
                    f"- {witness['full_name']}, vecino(a) de esta ciudad y hábil por derecho."
                )
        else:
            raw_lines.append(
                f"Otrosí {num} ({title}). - Declaro bajo juramento que los hechos descritos "
                "corresponden a lo que personalmente observé, asumiendo las responsabilidades que "
                "la ley establece en caso de denuncia falsa."
            )

    raw_lines.extend(
        [
            f"Sucre, {document_date_long}.",
            owner.full_name,
            f"C.I. N° {ci_display}",
            "DENUNCIANTE",
        ]
    )

    if complaint.evidences:
        raw_lines.append("ANEXO FOTOGRAFICO")
        for idx, item in enumerate(complaint.evidences, start=1):
            raw_lines.append(f"- Fotografia {idx}: {item.object_key} ({item.mime_type})")

    all_lines = _wrap_pdf_lines(raw_lines, width=80)
    lines_per_page = 48
    pages = [
        all_lines[idx : idx + lines_per_page]
        for idx in range(0, max(1, len(all_lines)), lines_per_page)
    ]

    page_obj_nums = [4 + idx * 2 for idx in range(len(pages))]
    kids_ref = " ".join(f"{num} 0 R" for num in page_obj_nums)
    objects: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        f"2 0 obj\n<< /Type /Pages /Kids [{kids_ref}] /Count {len(pages)} >>\nendobj\n".encode(
            "ascii"
        ),
        b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    for idx, page_lines in enumerate(pages):
        page_num = 4 + idx * 2
        content_num = 5 + idx * 2
        ops = ["BT", "/F1 10 Tf", "99 836 Td", "15 TL"]
        for line_idx, line in enumerate(page_lines):
            prefix = "" if line_idx == 0 else "T* "
            ops.append(f"{prefix}({_escape_pdf_text(line)}) Tj")
        ops.append("ET")
        stream_bytes = "\n".join(ops).encode("latin-1")
        objects.append(
            (
                f"{page_num} 0 obj\n"
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 935] "
                f"/Resources << /Font << /F1 3 0 R >> >> /Contents {content_num} 0 R >>\n"
                f"endobj\n"
            ).encode("ascii")
        )
        objects.append(
            f"{content_num} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )

    output = bytearray(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for obj in objects:
        offsets.append(len(output))
        output.extend(obj)

    xref_offset = len(output)
    output.extend(f"xref\n0 {len(offsets)}\n".encode("ascii"))
    output.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    output.extend(
        (
            f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\n"
            f"startxref\n{xref_offset}\n%%EOF\n"
        ).encode("ascii")
    )
    return bytes(output)


def _build_photo_annex_items(
    *,
    complaint: Complaint,
    s3_client: S3ClientProtocol | None,
    embed_base64: bool = True,
) -> list[dict[str, str]]:
    """Build photographic annex items as base64 data URIs (PDF) or presigned URLs (preview)."""
    if s3_client is None:
        return []

    photos = sorted(
        (
            item
            for item in complaint.evidences
            if item.evidence_type == EvidenceType.FOTO and item.mime_type in MIME_TO_EXTENSION
        ),
        key=lambda item: (item.created_at, str(item.id)),
    )
    evidence_bucket = get_settings().MINIO_BUCKET_EVIDENCES
    annex_items: list[dict[str, str]] = []
    for item in photos:
        if embed_base64:
            if not hasattr(s3_client, "get_object"):
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Internal storage client is required for PDF photo embedding.",
                )
            try:
                raw_bytes = fetch_evidence_bytes(
                    object_key=item.object_key,
                    client=s3_client,  # type: ignore[arg-type]
                )
            except UploadValidationError as exc:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
            encoded = base64.b64encode(raw_bytes).decode("ascii")
            data_uri = f"data:{item.mime_type};base64,{encoded}"
            annex_items.append(
                {
                    "image_url": data_uri,
                    "data_uri": data_uri,
                    "mime_type": item.mime_type,
                    "object_key": item.object_key,
                }
            )
        else:
            try:
                presigned = generate_presigned_download(
                    object_key=item.object_key,
                    bucket=evidence_bucket,
                    client=s3_client,
                )
            except UploadValidationError as exc:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
            annex_items.append(
                {
                    "image_url": presigned.download_url,
                    "mime_type": item.mime_type,
                    "object_key": item.object_key,
                }
            )
    return annex_items


def render_complaint_html(
    *,
    session: Session,
    complaint: Complaint,
    owner: User,
    s3_client: S3ClientProtocol | None = None,
    embed_photos_as_data_uri: bool = True,
) -> str:
    """Render the formal Documento de Denuncia HTML with embedded or presigned photo annex."""
    category = complaint.offense_category or _get_category_or_404(
        session, complaint.offense_category_id
    )
    photo_annex = _build_photo_annex_items(
        complaint=complaint,
        s3_client=s3_client,
        embed_base64=embed_photos_as_data_uri,
    )
    authority_header = (
        _TARGET_AUTHORITY_RECIPIENTS.get(complaint.target_authority)
        if complaint.target_authority is not None
        else None
    ) or _PENDING_AUTHORITY_RECIPIENT
    accused_parties = _resolve_accused_parties_for_render(complaint)
    witnesses = _resolve_witnesses_for_render(complaint)
    otrosies = _build_otrosies(complaint=complaint, witnesses=witnesses)
    offense_crime_label, penal_article_label = _resolve_offense_legal_labels(category)
    legal_basis_paragraphs = [
        paragraph.strip() for paragraph in category.legal_basis.split("\n\n") if paragraph.strip()
    ]

    template = _JINJA_ENV.get_template("complaint_pdf.html")
    return template.render(
        authority_header=authority_header,
        offense_crime_label=offense_crime_label,
        penal_article_label=penal_article_label,
        otrosies_heading="Otrosí. -" if len(otrosies) == 1 else "Otrosíes. -",
        full_name=owner.full_name,
        ci_display=_format_ci_display(owner.ci_number),
        address=owner.address or "No registrado",
        main_type=category.main_type.value,
        subtype_name=category.subtype_name,
        legal_basis=category.legal_basis,
        legal_basis_paragraphs=legal_basis_paragraphs,
        incident_date_long=_format_spanish_long_date(complaint.incident_date),
        incident_address=complaint.incident_address,
        latitude=complaint.latitude,
        longitude=complaint.longitude,
        accused_parties=accused_parties,
        accused_petitorio_text=_format_accused_petitorio_text(accused_parties),
        animal_description=complaint.animal_description or "No especificado.",
        otrosies=otrosies,
        document_date_long=_format_spanish_long_date(complaint.submitted_at or utc_now()),
        description=complaint.description,
        evidences=[
            {
                "evidence_type": item.evidence_type.value,
                "object_key": item.object_key,
                "mime_type": item.mime_type,
            }
            for item in complaint.evidences
        ],
        photo_annex=photo_annex,
    )


def _is_missing_weasyprint_libs_error(exc: OSError) -> bool:
    message = str(exc).lower()
    return (
        "cannot load library" in message
        or "dlopen" in message
        or "libgobject" in message
        or "libpango" in message
    )


def render_complaint_pdf_bytes(
    *,
    session: Session,
    complaint: Complaint,
    owner: User,
    s3_client: S3DocumentClientProtocol | None = None,
) -> bytes:
    """Render the Documento de Denuncia PDF with WeasyPrint (or dev fallback on missing libs)."""
    html = render_complaint_html(
        session=session,
        complaint=complaint,
        owner=owner,
        s3_client=s3_client,
    )
    try:
        import weasyprint

        pdf_bytes = weasyprint.HTML(
            string=html,
            url_fetcher=_restricted_url_fetcher,
        ).write_pdf()
        return bytes(pdf_bytes)
    except OSError as exc:
        if (
            get_settings().ENVIRONMENT in {"staging", "production"}
            or not _is_missing_weasyprint_libs_error(exc)
        ):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="PDF rendering engine is unavailable in this environment.",
            ) from exc
        category = complaint.offense_category or _get_category_or_404(
            session, complaint.offense_category_id
        )
        return _build_minimal_pdf_bytes(
            tracking_code=complaint.tracking_code or "BORRADOR",
            owner=owner,
            complaint=complaint,
            category=category,
        )


def get_complaint_preview(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3ClientProtocol | None = None,
) -> tuple[Complaint, str]:
    """Return Step 4/5 HTML preview of Documento de Denuncia using presigned photo URLs."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_read_access(complaint, current_user)
    owner = session.get(User, complaint.user_id)
    if owner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Complaint owner missing.",
        )
    html = render_complaint_html(
        session=session,
        complaint=complaint,
        owner=owner,
        s3_client=s3_client,
        embed_photos_as_data_uri=False,
    )
    return complaint, html


def _next_tracking_sequence(*, session: Session, year: int) -> int:
    suffix = f"-{year}"
    max_code = session.exec(
        select(sa.func.max(Complaint.tracking_code)).where(
            Complaint.tracking_code.is_not(None),  # type: ignore[union-attr]
            Complaint.tracking_code.like(f"SOS-______-{year}"),  # type: ignore[union-attr]
        )
    ).one()
    if max_code and TRACKING_CODE_PATTERN.fullmatch(max_code):
        return int(max_code.split("-")[1]) + 1

    existing_codes = session.exec(
        select(Complaint.tracking_code).where(
            Complaint.tracking_code.is_not(None),  # type: ignore[union-attr]
            Complaint.tracking_code.like(f"SOS-%{suffix}"),  # type: ignore[union-attr]
        )
    ).all()
    max_seq = 0
    for code in existing_codes:
        if not code or not TRACKING_CODE_PATTERN.fullmatch(code):
            continue
        seq_part = int(code.split("-")[1])
        if seq_part > max_seq:
            max_seq = seq_part
    return max_seq + 1


def _cleanup_document_object(*, object_key: str, s3_client: S3DocumentClientProtocol) -> None:
    """Best-effort cleanup if PDF upload succeeded before a failed DB commit."""
    bucket = get_settings().MINIO_BUCKET_DOCUMENTS.strip()
    try:
        delete_storage_object(object_key=object_key, bucket=bucket, client=s3_client)
    except UploadValidationError as exc:
        logger.warning("Failed to clean up uncommitted PDF %s: %s", object_key, exc)


def submit_complaint(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3DocumentClientProtocol,
) -> Complaint:
    """Validate profile, authority, animal details, and 0-3 photos; freeze and upload PDF."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_owner(complaint, current_user)
    _ensure_mutable_draft(complaint)

    missing_fields = [
        field_name
        for field_name, value in (
            ("full_name", current_user.full_name),
            ("ci_number", current_user.ci_number),
            ("address", current_user.address),
        )
        if not value or not value.strip()
    ]
    if missing_fields:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Complete your user profile before submitting the complaint: "
                f"{', '.join(missing_fields)}."
            ),
        )

    if complaint.target_authority is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Select a target authority (FISCALIA or FELCDA) before submitting the complaint."
            ),
        )

    meaningful_animal_desc = " ".join((complaint.animal_description or "").split())
    if len(meaningful_animal_desc) < 15:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Complete the affected animal description (at least 15 characters) before "
                "submitting the complaint."
            ),
        )

    photo_count = len(complaint.evidences)
    if photo_count > MAX_PHOTOS_PER_COMPLAINT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Attach at most {MAX_PHOTOS_PER_COMPLAINT} photographs before submitting "
                "the complaint."
            ),
        )

    submission_time = utc_now()
    year = submission_time.astimezone(_BOLIVIA_TZ).year
    min_next_seq = 1

    for _attempt in range(5):
        seq = max(min_next_seq, _next_tracking_sequence(session=session, year=year))
        min_next_seq = seq + 1
        tracking_code = f"SOS-{seq:06d}-{year}"
        object_key = f"complaints/{complaint.id}/{tracking_code}.pdf"

        claim_stmt = (
            sa.update(Complaint)
            .where(
                Complaint.id == complaint.id,
                Complaint.is_immutable == sa.false(),
                Complaint.status == ComplaintStatus.BORRADOR,
            )
            .values(
                tracking_code=tracking_code,
                submitted_at=submission_time,
                status=ComplaintStatus.ENVIADA,
                is_immutable=True,
                pdf_url=object_key,
            )
            .execution_options(synchronize_session=False)
        )
        try:
            claim_result = session.execute(claim_stmt)
        except IntegrityError:
            session.rollback()
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            continue

        if claim_result.rowcount != 1:
            session.rollback()
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Complaint state changed concurrently; cannot submit.",
            )

        complaint.tracking_code = tracking_code
        complaint.submitted_at = submission_time
        complaint.status = ComplaintStatus.ENVIADA
        complaint.is_immutable = True
        complaint.pdf_url = object_key

        try:
            with session.no_autoflush:
                pdf_bytes = render_complaint_pdf_bytes(
                    session=session,
                    complaint=complaint,
                    owner=current_user,
                    s3_client=s3_client,
                )
        except HTTPException:
            session.rollback()
            raise

        try:
            stored_key = upload_document_bytes(
                data=pdf_bytes,
                object_key=object_key,
                mime_type="application/pdf",
                client=s3_client,
            )
        except UploadValidationError as exc:
            session.rollback()
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

        try:
            session.expire(complaint)
            session.commit()
            return _get_complaint_or_404(session, complaint_id)
        except IntegrityError:
            session.rollback()
            _cleanup_document_object(object_key=stored_key, s3_client=s3_client)
            complaint = _get_complaint_or_404(session, complaint_id)
            _ensure_mutable_draft(complaint)
            continue
        except SQLAlchemyError as exc:
            session.rollback()
            _cleanup_document_object(object_key=stored_key, s3_client=s3_client)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to finalize complaint submission.",
            ) from exc

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="Could not allocate a unique tracking code; please retry.",
    )


def get_complaint_pdf_download_url(
    *,
    session: Session,
    current_user: User,
    complaint_id: uuid.UUID,
    s3_client: S3ClientProtocol,
) -> PresignedDownloadResult:
    """Return a 180-second presigned GET URL for a submitted complaint's PDF."""
    complaint = _get_complaint_or_404(session, complaint_id)
    _ensure_complaint_read_access(complaint, current_user)
    if not complaint.is_immutable or not complaint.pdf_url:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="PDF document is only available after the complaint has been submitted.",
        )
    try:
        return generate_presigned_download(object_key=complaint.pdf_url, client=s3_client)
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


def list_institutional_complaints(
    *,
    session: Session,
    main_type: OffenseMainType | None = None,
    category_id: int | None = None,
    search: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> list[Complaint]:
    """List emitted immutable complaints for the University historical registry."""
    stmt = (
        select(Complaint)
        .where(Complaint.is_immutable == sa.true())
        .options(
            selectinload(Complaint.offense_category),  # type: ignore[arg-type]
            selectinload(Complaint.evidences),  # type: ignore[arg-type]
        )
    )
    if main_type is not None:
        stmt = stmt.join(OffenseCategory).where(OffenseCategory.main_type == main_type)
    if category_id is not None:
        stmt = stmt.where(Complaint.offense_category_id == category_id)
    pattern = build_like_search_pattern(search)
    if pattern is not None:
        stmt = stmt.where(
            sa.or_(
                sa.func.lower(sa.cast(Complaint.tracking_code, sa.String)).like(
                    pattern,
                    escape="\\",
                ),
                sa.func.lower(sa.cast(Complaint.incident_address, sa.String)).like(
                    pattern,
                    escape="\\",
                ),
            )
        )
    stmt = (
        stmt.order_by(sa.desc(Complaint.submitted_at))  # type: ignore[arg-type]
        .offset(offset)
        .limit(limit)
    )
    return list(session.exec(stmt).all())


def get_institutional_complaint_stats(*, session: Session) -> ComplaintStatsRead:
    """Compute historical statistics of emitted complaints for the University admin panel."""
    categories = list(
        session.exec(select(OffenseCategory).order_by(sa.asc(OffenseCategory.id))).all()  # type: ignore[arg-type]
    )
    category_map = {category.id: category for category in categories}

    grouped_rows = session.exec(
        select(Complaint.offense_category_id, sa.func.count())
        .where(Complaint.is_immutable == sa.true())
        .group_by(Complaint.offense_category_id)
    ).all()

    total_submitted = 0
    total_maltrato = 0
    total_biocidio = 0
    by_category: list[ComplaintCategoryStat] = []

    for cat_id, raw_count in grouped_rows:
        count = int(raw_count)
        category = category_map.get(cat_id)
        if category is None:
            continue
        total_submitted += count
        if category.main_type == OffenseMainType.MALTRATO:
            total_maltrato += count
        else:
            total_biocidio += count
        by_category.append(
            ComplaintCategoryStat(
                category_id=cat_id,
                main_type=category.main_type,
                subtype_name=category.subtype_name,
                count=count,
            )
        )

    by_category.sort(key=lambda item: (-item.count, item.category_id))

    total_with_coordinates = int(
        session.exec(
            select(sa.func.count())
            .select_from(Complaint)
            .where(
                Complaint.is_immutable == sa.true(),
                sa.cast(Complaint.latitude, sa.Float).is_not(None),
                sa.cast(Complaint.longitude, sa.Float).is_not(None),
            )
        ).one()
    )
    total_photos = int(
        session.exec(
            select(sa.func.count())
            .select_from(ComplaintEvidence)
            .join(Complaint, ComplaintEvidence.complaint_id == Complaint.id)  # type: ignore[arg-type]
            .where(Complaint.is_immutable == sa.true())
        ).one()
    )

    return ComplaintStatsRead(
        total_submitted=total_submitted,
        total_maltrato=total_maltrato,
        total_biocidio=total_biocidio,
        total_with_coordinates=total_with_coordinates,
        total_photos=total_photos,
        by_category=by_category,
    )
