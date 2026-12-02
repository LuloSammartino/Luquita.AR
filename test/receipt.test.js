import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptAmount,extractPdfText,readReceipt,ReceiptError} from '../src/receipt.js';

// PDF mínimo en memoria para verificar el lector real, sin servicios ni archivos privados.
function pdf(text){
  const stream=`BT /F1 12 Tf 50 750 Td (${text}) Tj ET`;
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let content='%PDF-1.4\n';const offsets=[0];
  objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(content));content+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const xref=Buffer.byteLength(content);
  content+=`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(content);
}
for(const [text,amount] of [
  ['Operacion 12345678 Fecha 16/11/2026 Importe total: $ 4.000,50',4000.5],
  ['Subtotal $1000 Comision $100 Total pagado $1.100,00',1100],
  ['Comprobante de transferencia $ 8500',8500],
  ['Monto\nARS 20 000,00',20000],['Total $500\nTotal $500',500],
])test(`extrae ${amount}`,()=>assert.equal(receiptAmount(text),amount));
for(const text of ['Operacion 12345678 Fecha 16/11/2026','Total $100 Total $200','$100 y $200','Total USD 100','Total $0'])test(`no inventa monto: ${text}`,()=>assert.throws(()=>receiptAmount(text),ReceiptError));
test('extrae texto de un PDF real y prepara el movimiento Peaje',async()=>{
  const buffer=pdf('TelePASE - Total pagado: $ 4.000,50');
  assert.match(await extractPdfText(buffer),/4\.000,50/);
  const telegram={download:async id=>{assert.equal(id,'test-file');return buffer;}};
  const message={date:1794830400,document:{mime_type:'application/pdf',file_name:'comprobante.pdf',file_id:'test-file'}};
  const item=await readReceipt(telegram,message,{timestamp:Date.parse('2026-11-16T15:00:00Z'),year:2026});
  assert.equal(item.amount,4000.5);assert.equal(item.category,'Peaje');assert.equal(item.date,'2026-11-16');
  const other=await readReceipt({download:async()=>pdf('Total $100')},message,{timestamp:Date.parse('2026-11-16T15:00:00Z'),year:2026});
  assert.equal(other.category,'Otros');
  const caption=await readReceipt(telegram,{...message,caption:'Nafta 15/11/2026'},{timestamp:Date.parse('2026-11-16T15:00:00Z'),year:2026});
  assert.equal(caption.category,'Nafta');assert.equal(caption.date,'2026-11-15');
});
test('rechaza archivos inválidos y PDF sin texto útil sin dejarlos reintentando',async()=>{
  await assert.rejects(extractPdfText(Buffer.from('no es pdf')),ReceiptError);
  await assert.rejects(extractPdfText(pdf('')),error=>error instanceof ReceiptError&&error.message.includes('OCR'));
  let downloaded=false;
  const telegram={download:async()=>{downloaded=true;}};
  await assert.rejects(readReceipt(telegram,{document:{mime_type:'image/png',file_name:'foto.png'}},{}),ReceiptError);
  await assert.rejects(readReceipt(telegram,{document:{mime_type:'application/pdf',file_size:21*1024*1024}},{}),ReceiptError);
  assert.equal(downloaded,false);
});
