import { normalize,parseExpense } from './parser.js';

export class ReceiptError extends Error {}
const numeric='(?:\\d{1,3}(?:[. ]\\d{3})+(?:,\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
function amounts(text,pattern){
  return [...text.matchAll(pattern)].map(match=>{
    const raw=match[1].replace(/ /g,'');
    return raw.includes(',')?Number(raw.replace(/\./g,'').replace(',','.')):/^\d{1,3}(\.\d{3})+$/.test(raw)?Number(raw.replace(/\./g,'')):Number(raw);
  });
}
export function receiptAmount(text){
  const normalized=normalize(text);
  if(/\b(usd|dolares|eur|euros)\b|us\$/.test(normalized)) throw new ReceiptError('El comprobante indica moneda extranjera. Por ahora registro solo ARS.');
  const patterns=[
    new RegExp(`\\b(?:total\\s+(?:pagado|abonado|a pagar)|importe\\s+total|monto\\s+total)\\s*[:=]?\\s*(?:ars|\\$)?\\s*(${numeric})(?![\\d.,])`,'g'),
    new RegExp(`\\b(?:total|importe|monto)\\s*[:=]?\\s*(?:ars|\\$)?\\s*(${numeric})(?![\\d.,])`,'g'),
    new RegExp(`(?:\\$|\\bars)\\s*(${numeric})(?![\\d.,])`,'g'),
  ];
  for(const pattern of patterns){
    const candidates=[...new Set(amounts(normalized,pattern))];
    if(!candidates.length) continue;
    if(candidates.length!==1) throw new ReceiptError('Encontré varios montos posibles. Mandame el monto y la categoría por texto para evitar registrar un importe incorrecto.');
    const amount=candidates[0];
    if(!Number.isFinite(amount)||amount<=0||amount>1e10) throw new ReceiptError('El monto del comprobante no es válido. Mandámelo por texto.');
    return amount;
  }
  throw new ReceiptError('No pude identificar el monto del comprobante. Mandame el monto y la categoría por texto.');
}
export async function extractPdfText(buffer){
  if(!buffer.subarray(0,1024).includes(Buffer.from('%PDF-'))) throw new ReceiptError('El archivo no parece ser un PDF válido.');
  const {PDFParse}=await import('pdf-parse');
  const parser=new PDFParse({data:new Uint8Array(buffer)});
  try{
    const info=await parser.getInfo();
    if(info.total>10) throw new ReceiptError('Mandame un comprobante de hasta 10 páginas.');
    const result=await parser.getText();
    const text=result.pages.map(page=>page.text).join('\n');
    if(!text.trim()||!/[\d]/.test(text)) throw new ReceiptError('Este PDF no tiene texto legible; puede ser un escaneo. Todavía no hago OCR. Mandame el monto por texto.');
    return text;
  }catch(error){
    if(error instanceof ReceiptError) throw error;
    throw new ReceiptError('No pude leer el PDF. Puede estar dañado o protegido con contraseña. Mandame el monto por texto.');
  }finally{await parser.destroy();}
}
export async function readReceipt(telegram,message,options){
  const doc=message.document;
  if(doc.mime_type!=='application/pdf'&&!/\.pdf$/i.test(doc.file_name||'')) throw new ReceiptError('Por ahora acepto comprobantes PDF.');
  if(doc.file_size>20*1024*1024) throw new ReceiptError('El PDF supera 20 MB.');
  const data=await telegram.download(doc.file_id);
  const text=await extractPdfText(data);
  const amount=receiptAmount(text);
  const category=/\b(telepase|peaje|autopistas)\b/.test(normalize(text))?'Peaje':'Otros';
  let item;
  try{item=parseExpense(`${String(amount).replace('.',',')} ${message.caption||category}`,options);}
  catch(error){throw new ReceiptError(`${error.message} Enviá el PDF con una categoría en el comentario, por ejemplo “Peaje”.`);}
  item.description=`Comprobante PDF: ${String(doc.file_name||'comprobante.pdf').slice(0,200)}${message.caption?` · ${message.caption.slice(0,500)}`:''}. Fecha tomada del mensaje salvo indicación en el comentario.`;
  return item;
}
