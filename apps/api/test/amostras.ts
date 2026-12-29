import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { createHash } from 'node:crypto';
export const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
export async function amostras() {
  const doc = await PDFDocument.create();
  doc.addPage([180, 100]).drawText('Ensaio 0047', { size: 14, x: 20, y: 40 });
  const imagem = sharp({ create: { width: 24, height: 32, channels: 3, background: '#42765b' } });
  return [
    { nome: 'Ficha.pdf', tipo: 'application/pdf', bytes: Buffer.from(await doc.save()) },
    { nome: 'Brinco.jpg', tipo: 'image/jpeg', bytes: await imagem.jpeg().toBuffer() },
    { nome: 'Lote.png', tipo: 'image/png', bytes: await imagem.png().toBuffer() },
  ];
}
