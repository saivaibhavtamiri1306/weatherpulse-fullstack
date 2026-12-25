import PDFDocument from 'pdfkit';

function toAsciiSafe(val) {
  return String(val ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapeCsv(val) {
  const str = String(val ?? '');
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function escapeXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function toCsv(records) {
  const headers = [
    'id', 'input_query', 'resolved_location', 'country',
    'latitude', 'longitude', 'start_date', 'end_date',
    'min_temp_c', 'avg_temp_c', 'max_temp_c', 'notes', 'created_at'
  ];
  const lines = [headers.join(',')];
  for (const r of records) {
    lines.push(headers.map((h) => escapeCsv(r[h])).join(','));
  }
  return lines.join('\n');
}

export function toXml(records) {
  const items = records
    .map(
      (r) => `  <record id="${escapeXml(r.id)}">
    <inputQuery>${escapeXml(r.input_query)}</inputQuery>
    <resolvedLocation>${escapeXml(r.resolved_location)}</resolvedLocation>
    <country>${escapeXml(r.country)}</country>
    <coordinates lat="${escapeXml(r.latitude)}" lon="${escapeXml(r.longitude)}" />
    <dateRange start="${escapeXml(r.start_date)}" end="${escapeXml(r.end_date)}" />
    <temperatureC min="${escapeXml(r.min_temp_c)}" avg="${escapeXml(r.avg_temp_c)}" max="${escapeXml(r.max_temp_c)}" />
    <notes>${escapeXml(r.notes)}</notes>
    <createdAt>${escapeXml(r.created_at)}</createdAt>
  </record>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<weatherRecords>\n${items}\n</weatherRecords>`;
}

export function toMarkdown(records) {
  const header =
    '# WeatherPulse Saved Weather Records\n\n' +
    '| ID | Location | Date Range | Min (°C) | Avg (°C) | Max (°C) | Notes |\n' +
    '|---|---|---|---:|---:|---:|---|\n';
  const rows = records
    .map(
      (r) =>
        `| ${r.id} | ${r.resolved_location} | ${r.start_date} to ${r.end_date} | ${r.min_temp_c ?? '-'} | ${r.avg_temp_c ?? '-'} | ${r.max_temp_c ?? '-'} | ${(r.notes || '-').replace(/\|/g, '\\|')} |`
    )
    .join('\n');
  return header + rows + '\n';
}

export function streamPdf(records, res) {
  const doc = new PDFDocument({ margin: 45, autoFirstPage: true });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="weather-records.pdf"');
  doc.pipe(res);

  doc.fontSize(20).fillColor('#0f172a').text('WeatherPulse — Saved Weather Report');
  doc.fontSize(10).fillColor('#475569').text('Prepared by Tamiri Sai Vaibhav | PM Accelerator AI Engineer Intern Technical Assessment');
  doc.moveDown();

  if (records.length === 0) {
    doc.fontSize(12).fillColor('#000000').text('No saved weather records found.');
  } else {
    records.forEach((r, idx) => {
      if (doc.y > 700) doc.addPage();
      doc.fontSize(12).fillColor('#0f172a').text(`${idx + 1}. ${toAsciiSafe(r.resolved_location)} (${r.start_date} to ${r.end_date})`);
      doc
        .fontSize(10)
        .fillColor('#334155')
        .text(`   Coords: ${Number(r.latitude).toFixed(4)}, ${Number(r.longitude).toFixed(4)} | Min: ${r.min_temp_c} C | Avg: ${r.avg_temp_c} C | Max: ${r.max_temp_c} C`);
      if (r.notes) doc.text(`   Notes: ${toAsciiSafe(r.notes)}`);
      doc.moveDown(0.6);
    });
  }
  doc.end();
}
