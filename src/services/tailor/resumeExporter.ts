import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFString,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Packer,
  Paragraph,
  TextRun,
} from "docx";

export interface ExportRole {
  company: string;
  title: string;
  startDate: string;
  endDate?: string;
  isCurrent?: boolean;
  bullets: string[];
}

export interface ExportProject {
  name: string;
  description: string;
  technologies?: string[];
  url?: string;
}

export interface ExportEducation {
  institution: string;
  degree: string;
  graduationYear?: string;
}

export interface ExportResumePayload {
  fullName: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedinUrl?: string;
  summary?: string;
  targetRoleTitle?: string;
  skills: string[];
  roles: ExportRole[];
  projects?: ExportProject[];
  education?: ExportEducation[];
}

function normalizeUrl(raw?: string): string | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^mailto:|^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function addPdfUriAnnotation(
  pdfDoc: PDFDocument,
  page: PDFPage,
  rect: { x: number; y: number; width: number; height: number; uri: string }
) {
  const linkAnnot = pdfDoc.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [rect.x, rect.y - 2, rect.x + rect.width, rect.y + rect.height],
    Border: [0, 0, 0],
    A: {
      Type: "Action",
      S: "URI",
      URI: PDFString.of(rect.uri),
    },
  });
  const annotRef = pdfDoc.context.register(linkAnnot);
  const existing = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (existing) {
    existing.push(annotRef);
  } else {
    page.node.set(PDFName.of("Annots"), pdfDoc.context.obj([annotRef]));
  }
}

/** Normalizes characters outside WinAnsi so pdf-lib standard fonts never throw. */
function toWinAnsiSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2022\u25CF]/g, "-")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ");
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = toWinAnsiSafe(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function generateResumePdfBytes(payload: ExportResumePayload): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 612;
  const pageHeight = 792;
  const margin = 46;
  const maxWidth = pageWidth - margin * 2;

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const drawSectionHeader = (title: string) => {
    ensureSpace(28);
    y -= 8;
    page.drawText(toWinAnsiSafe(title.toUpperCase()), {
      x: margin,
      y,
      size: 10.5,
      font: fontBold,
      color: rgb(0.08, 0.13, 0.23),
    });
    y -= 4;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: rgb(0.2, 0.2, 0.2),
    });
    y -= 13;
  };

  // Header
  const nameText = toWinAnsiSafe(payload.fullName.toUpperCase());
  const nameWidth = fontBold.widthOfTextAtSize(nameText, 17);
  page.drawText(nameText, {
    x: Math.max(margin, (pageWidth - nameWidth) / 2),
    y,
    size: 17,
    font: fontBold,
    color: rgb(0, 0, 0),
  });
  y -= 16;

  if (payload.targetRoleTitle) {
    const roleText = toWinAnsiSafe(payload.targetRoleTitle.toUpperCase());
    const roleW = fontBold.widthOfTextAtSize(roleText, 9.5);
    page.drawText(roleText, {
      x: Math.max(margin, (pageWidth - roleW) / 2),
      y,
      size: 9.5,
      font: fontBold,
      color: rgb(0.25, 0.25, 0.25),
    });
    y -= 13;
  }

  const contactItems: Array<{ text: string; uri?: string }> = [];
  if (payload.location) contactItems.push({ text: toWinAnsiSafe(payload.location) });
  if (payload.phone) contactItems.push({ text: toWinAnsiSafe(payload.phone) });
  if (payload.email) {
    contactItems.push({ text: toWinAnsiSafe(payload.email), uri: `mailto:${payload.email.trim()}` });
  }
  if (payload.linkedinUrl) {
    const uri = normalizeUrl(payload.linkedinUrl);
    if (uri) {
      contactItems.push({
        text: toWinAnsiSafe(payload.linkedinUrl.replace(/^https?:\/\//i, "")),
        uri,
      });
    }
  }

  if (contactItems.length > 0) {
    const sep = " | ";
    const sepW = fontRegular.widthOfTextAtSize(sep, 9);
    const totalW =
      contactItems.reduce((sum, item) => sum + fontRegular.widthOfTextAtSize(item.text, 9), 0) +
      sepW * (contactItems.length - 1);
    let cursorX = Math.max(margin, (pageWidth - totalW) / 2);

    contactItems.forEach((item, idx) => {
      const w = fontRegular.widthOfTextAtSize(item.text, 9);
      page.drawText(item.text, {
        x: cursorX,
        y,
        size: 9,
        font: fontRegular,
        color: item.uri ? rgb(0.18, 0.37, 0.54) : rgb(0.2, 0.2, 0.2),
      });
      if (item.uri) {
        addPdfUriAnnotation(pdfDoc, page, {
          x: cursorX,
          y,
          width: w,
          height: 10,
          uri: item.uri,
        });
      }
      cursorX += w;
      if (idx < contactItems.length - 1) {
        page.drawText(sep, {
          x: cursorX,
          y,
          size: 9,
          font: fontRegular,
          color: rgb(0.2, 0.2, 0.2),
        });
        cursorX += sepW;
      }
    });
    y -= 12;
  }

  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1.25,
    color: rgb(0, 0, 0),
  });
  y -= 12;

  if (payload.summary) {
    drawSectionHeader("Professional Summary");
    for (const line of wrapText(payload.summary, fontRegular, 10, maxWidth)) {
      ensureSpace(14);
      page.drawText(line, { x: margin, y, size: 10, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
      y -= 13.5;
    }
  }

  if (payload.skills.length > 0) {
    drawSectionHeader("Technical Skills");
    for (const line of wrapText(payload.skills.join(", "), fontRegular, 9.5, maxWidth)) {
      ensureSpace(13);
      page.drawText(line, { x: margin, y, size: 9.5, font: fontRegular, color: rgb(0.1, 0.1, 0.1) });
      y -= 13;
    }
  }

  if (payload.roles.length > 0) {
    drawSectionHeader("Work Experience");
    for (const role of payload.roles) {
      ensureSpace(26);
      const headerLeft = toWinAnsiSafe(`${role.title} | ${role.company}`);
      const dateRange = toWinAnsiSafe(
        `${role.startDate} - ${role.isCurrent ? "Present" : role.endDate || "Present"}`
      );
      page.drawText(headerLeft, { x: margin, y, size: 10, font: fontBold, color: rgb(0, 0, 0) });
      const dateW = fontRegular.widthOfTextAtSize(dateRange, 9.5);
      page.drawText(dateRange, {
        x: pageWidth - margin - dateW,
        y,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.25, 0.25, 0.25),
      });
      y -= 14;

      for (const bullet of role.bullets) {
        const lines = wrapText(bullet, fontRegular, 9.5, maxWidth - 14);
        lines.forEach((line, idx) => {
          ensureSpace(13);
          if (idx === 0) {
            page.drawText("-", { x: margin + 3, y, size: 9.5, font: fontBold, color: rgb(0, 0, 0) });
          }
          page.drawText(line, {
            x: margin + 14,
            y,
            size: 9.5,
            font: fontRegular,
            color: rgb(0.12, 0.12, 0.12),
          });
          y -= 12.5;
        });
      }
      y -= 4;
    }
  }

  if (payload.projects && payload.projects.length > 0) {
    drawSectionHeader("Selected Projects");
    for (const proj of payload.projects) {
      ensureSpace(26);
      const tech = proj.technologies?.length ? ` (${proj.technologies.join(", ")})` : "";
      const titleText = toWinAnsiSafe(`${proj.name}${tech}`);
      page.drawText(titleText, {
        x: margin,
        y,
        size: 10,
        font: fontBold,
        color: rgb(0, 0, 0),
      });

      const projUri = normalizeUrl(proj.url);
      if (projUri) {
        const displayUrl = toWinAnsiSafe(projUri.replace(/^https?:\/\//i, ""));
        const urlW = fontRegular.widthOfTextAtSize(displayUrl, 8.5);
        const titleW = fontBold.widthOfTextAtSize(titleText, 10);
        if (margin + titleW + 10 + urlW <= pageWidth - margin) {
          const linkX = pageWidth - margin - urlW;
          page.drawText(displayUrl, {
            x: linkX,
            y,
            size: 8.5,
            font: fontRegular,
            color: rgb(0.18, 0.37, 0.54),
          });
          addPdfUriAnnotation(pdfDoc, page, {
            x: linkX,
            y,
            width: urlW,
            height: 10,
            uri: projUri,
          });
        } else {
          y -= 12;
          ensureSpace(14);
          page.drawText(displayUrl, {
            x: margin,
            y,
            size: 8.5,
            font: fontRegular,
            color: rgb(0.18, 0.37, 0.54),
          });
          addPdfUriAnnotation(pdfDoc, page, {
            x: margin,
            y,
            width: urlW,
            height: 10,
            uri: projUri,
          });
        }
      }

      y -= 13;
      for (const line of wrapText(proj.description, fontRegular, 9.5, maxWidth)) {
        ensureSpace(13);
        page.drawText(line, {
          x: margin,
          y,
          size: 9.5,
          font: fontRegular,
          color: rgb(0.12, 0.12, 0.12),
        });
        y -= 12.5;
      }
      y -= 3;
    }
  }

  if (payload.education && payload.education.length > 0) {
    drawSectionHeader("Education");
    for (const edu of payload.education) {
      ensureSpace(18);
      const left = toWinAnsiSafe(`${edu.degree} | ${edu.institution}`);
      page.drawText(left, { x: margin, y, size: 9.5, font: fontBold, color: rgb(0, 0, 0) });
      if (edu.graduationYear) {
        const yr = toWinAnsiSafe(edu.graduationYear);
        const yrW = fontRegular.widthOfTextAtSize(yr, 9.5);
        page.drawText(yr, {
          x: pageWidth - margin - yrW,
          y,
          size: 9.5,
          font: fontRegular,
          color: rgb(0.25, 0.25, 0.25),
        });
      }
      y -= 14;
    }
  }

  return pdfDoc.save();
}

export async function generateResumeDocxBuffer(payload: ExportResumePayload): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: payload.fullName.toUpperCase(),
          bold: true,
          size: 32,
          font: "Calibri",
        }),
      ],
    }),
  ];

  if (payload.targetRoleTitle) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 60 },
        children: [
          new TextRun({
            text: payload.targetRoleTitle.toUpperCase(),
            bold: true,
            size: 20,
            font: "Calibri",
          }),
        ],
      })
    );
  }

  const contactParts = [payload.location, payload.phone, payload.email].filter(Boolean);
  if (contactParts.length > 0) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 180 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 12, color: "000000" },
        },
        children: [
          new TextRun({
            text: contactParts.join(" | "),
            size: 19,
            font: "Calibri",
          }),
        ],
      })
    );
  }

  const addSectionTitle = (title: string) => {
    children.push(
      new Paragraph({
        spacing: { before: 180, after: 80 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: "000000" },
        },
        children: [
          new TextRun({
            text: title.toUpperCase(),
            bold: true,
            size: 22,
            font: "Calibri",
          }),
        ],
      })
    );
  };

  if (payload.summary) {
    addSectionTitle("Professional Summary");
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: payload.summary, size: 21, font: "Calibri" })],
      })
    );
  }

  if (payload.skills.length > 0) {
    addSectionTitle("Technical Skills");
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: payload.skills.join(", "), size: 20, font: "Calibri" })],
      })
    );
  }

  if (payload.roles.length > 0) {
    addSectionTitle("Work Experience");
    for (const role of payload.roles) {
      const dateRange = `${role.startDate} - ${role.isCurrent ? "Present" : role.endDate || "Present"}`;
      children.push(
        new Paragraph({
          spacing: { before: 100, after: 40 },
          children: [
            new TextRun({ text: `${role.title} | ${role.company}`, bold: true, size: 21, font: "Calibri" }),
            new TextRun({ text: `   (${dateRange})`, size: 19, font: "Calibri" }),
          ],
        })
      );
      for (const bullet of role.bullets) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 40 },
            children: [new TextRun({ text: bullet, size: 20, font: "Calibri" })],
          })
        );
      }
    }
  }

  if (payload.projects && payload.projects.length > 0) {
    addSectionTitle("Selected Projects");
    for (const proj of payload.projects) {
      const tech = proj.technologies?.length ? ` (${proj.technologies.join(", ")})` : "";
      const projUri = normalizeUrl(proj.url);
      children.push(
        new Paragraph({
          spacing: { before: 80, after: 30 },
          children: [
            new TextRun({ text: `${proj.name}${tech}`, bold: true, size: 21, font: "Calibri" }),
            ...(projUri
              ? [
                  new TextRun({ text: "  —  ", size: 19, font: "Calibri" }),
                  new ExternalHyperlink({
                    link: projUri,
                    children: [
                      new TextRun({
                        text: projUri.replace(/^https?:\/\//i, ""),
                        style: "Hyperlink",
                        size: 19,
                        font: "Calibri",
                      }),
                    ],
                  }),
                ]
              : []),
          ],
        })
      );
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [new TextRun({ text: proj.description, size: 20, font: "Calibri" })],
        })
      );
    }
  }

  if (payload.education && payload.education.length > 0) {
    addSectionTitle("Education");
    for (const edu of payload.education) {
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({ text: `${edu.degree} | ${edu.institution}`, bold: true, size: 20, font: "Calibri" }),
            ...(edu.graduationYear
              ? [new TextRun({ text: `   (${edu.graduationYear})`, size: 19, font: "Calibri" })]
              : []),
          ],
        })
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } },
        },
        children,
      },
    ],
  });

  return Packer.toBuffer(doc);
}
