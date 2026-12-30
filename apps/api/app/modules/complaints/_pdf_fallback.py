"""Minimal pure-Python PDF 1.4 fallback for development environments lacking WeasyPrint libs."""

import textwrap
from typing import TypedDict


class FallbackPdfEvidence(TypedDict):
    """Minimal serialized evidence entry shared between HTML rendering and dev PDF fallback."""

    evidence_type: str
    object_key: str
    mime_type: str


class FallbackPdfContext(TypedDict):
    """Pre-formatted complaint document context shared with HTML rendering."""

    authority_header: str
    offense_crime_label: str
    penal_article_label: str
    otrosies_heading: str
    full_name: str
    ci_display: str
    address: str
    legal_basis_paragraphs: list[str]
    incident_date_long: str
    incident_address: str
    latitude: float | None
    longitude: float | None
    accused_parties: list[dict[str, str | None]]
    accused_petitorio_text: str
    animal_description: str
    otrosies: list[dict[str, object]]
    document_date_long: str
    description: str
    evidences: list[FallbackPdfEvidence]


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


def render_minimal_pdf_from_context(context: FallbackPdfContext) -> bytes:
    """Generate a valid Type1 Helvetica PDF 1.4 fallback from pre-rendered document context."""
    raw_lines = [
        context["authority_header"],
        f"Denuncia por {context['offense_crime_label']}",
        context["otrosies_heading"],
        (
            f"{context['full_name']}, mayor de edad, con cédula de identidad N° "
            f"{context['ci_display']}, vecino(a) de esta ciudad, con domicilio real en "
            f"{context['address']}, y hábil por derecho, presentándome ante su autoridad "
            "con respeto expongo y pido:"
        ),
        "I. RELACIÓN FÁCTICA. -",
        context["description"],
        (
            f"El hecho se produjo en fecha {context['incident_date_long']} en "
            f"{context['incident_address']}."
        ),
    ]
    if context["latitude"] is not None and context["longitude"] is not None:
        raw_lines.append(
            f"Coordenadas GPS de referencia: Latitud {context['latitude']}, "
            f"Longitud {context['longitude']}."
        )

    raw_lines.extend(
        [
            "II. ANIMAL(ES) AFECTADO(S). -",
            context["animal_description"],
            "III. PRESUNTO RESPONSABLE. -",
        ]
    )
    if context["accused_parties"]:
        for idx, person in enumerate(context["accused_parties"], start=1):
            addr_part = (
                f", con domicilio en {person['address']}"
                if person.get("address")
                else ", con domicilio desconocido"
            )
            raw_lines.append(f"{idx}. {person['full_name']}{addr_part}.")
    else:
        raw_lines.append("Autor o autores por identificar.")

    raw_lines.append("IV. FUNDAMENTACIÓN LEGAL. -")
    raw_lines.extend(context["legal_basis_paragraphs"])

    raw_lines.extend(
        [
            "V. PETITORIO. -",
            (
                "Por lo expuesto y al amparo de los Arts. 284 y 285 del Código de Procedimiento "
                "Penal y del Art. 5, parágrafo I, inciso d, de la Ley N° 700, formulo DENUNCIA "
                f"en contra de {context['accused_petitorio_text']} por el presunto delito de "
                f"{context['offense_crime_label']}, tipificado y sancionado por el "
                f"{context['penal_article_label']} del Código Penal, solicitando a su autoridad "
                "admitir la presente denuncia y disponer el inicio de la investigación."
            ),
            "Justicia",
        ]
    )

    for otrosi in context["otrosies"]:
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
            f"Sucre, {context['document_date_long']}.",
            context["full_name"],
            f"C.I. N° {context['ci_display']}",
            "DENUNCIANTE",
        ]
    )

    if context["evidences"]:
        raw_lines.append("ANEXO FOTOGRAFICO")
        for idx, item in enumerate(context["evidences"], start=1):
            raw_lines.append(f"- Fotografia {idx}: {item['object_key']} ({item['mime_type']})")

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
