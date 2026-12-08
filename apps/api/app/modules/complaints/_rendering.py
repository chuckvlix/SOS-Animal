"""HTML preview and PDF rendering helpers for Documento de Denuncia."""

import base64
import re
import textwrap
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, status
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlmodel import Session

from app.core.config import get_settings
from app.core.database import utc_now
from app.core.storage import (
    ALLOWED_EVIDENCE_MIME_TYPES,
    S3ClientProtocol,
    S3DocumentClientProtocol,
    UploadValidationError,
    fetch_evidence_bytes,
    generate_presigned_download,
)
from app.modules.auth.models import User
from app.modules.complaints._catalog import _get_category_or_404
from app.modules.complaints._helpers import (
    _ensure_complaint_read_access,
    _get_complaint_or_404,
    _resolve_accused_parties_for_render,
    _resolve_witnesses_for_render,
)
from app.modules.complaints.models import (
    Complaint,
    EvidenceType,
    OffenseCategory,
    OffenseMainType,
    TargetAuthority,
)

_TEMPLATES_DIR = Path(__file__).resolve().parents[2] / "templates"
_JINJA_ENV = Environment(
    loader=FileSystemLoader(str(_TEMPLATES_DIR)),
    autoescape=select_autoescape(["html", "xml"]),
)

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

_ALLOWED_DATA_IMAGE_PREFIXES: tuple[str, ...] = tuple(
    f"data:{mime};base64," for mime in sorted(ALLOWED_EVIDENCE_MIME_TYPES)
)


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
            if item.evidence_type == EvidenceType.FOTO
            and item.mime_type in ALLOWED_EVIDENCE_MIME_TYPES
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
