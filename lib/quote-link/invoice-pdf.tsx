import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Document, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { paidLine, pdfText, thanksName, type Invoice } from "@/lib/quote-link/wrapup";

// The invoice as a one-page PDF (round 24, Keenan, 2026-12-10). White, with
// navy and gold, like every document Vesper prints (CLAUDE.md). Made from
// the accepted quote and the invoice's facts (lib/quote-link/wrapup.ts), so
// its total is the quote's to the cent.

const NAVY = "#132E3F";
const GOLD = "#B99257";
const GREY = "#5B6670";
const RULE = "#D9DEE2";

let logo: Promise<string | null> | null = null;
function logoData(): Promise<string | null> {
  logo ??= readFile(path.join(process.cwd(), "public", "brand", "vesper-logo-navy.png")).then(
    (bytes) => `data:image/png;base64,${bytes.toString("base64")}`,
    () => null,
  );
  return logo;
}

const styles = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 54, fontSize: 10.5, color: NAVY, fontFamily: "Helvetica", lineHeight: 1.4 },
  logo: { width: 132, height: 45 },
  brand: { fontSize: 16, fontFamily: "Helvetica-Bold", letterSpacing: 2, lineHeight: 1.2 },
  brandSub: { fontSize: 8, letterSpacing: 3, color: GOLD, marginTop: 2 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" },
  title: { fontSize: 20, fontFamily: "Helvetica-Bold", lineHeight: 1.3, textAlign: "right" },
  muted: { color: GREY },
  rule: { height: 1, backgroundColor: GOLD, marginTop: 14, marginBottom: 18, width: 64 },
  columns: { flexDirection: "row", justifyContent: "space-between", gap: 24 },
  column: { flexGrow: 1, flexBasis: 0 },
  heading: { fontSize: 8, fontFamily: "Helvetica-Bold", letterSpacing: 1.5, color: GREY, marginBottom: 4 },
  section: { marginTop: 18 },
  tableHead: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: NAVY, paddingBottom: 4, marginBottom: 2 },
  row: { flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: RULE },
  item: { flexGrow: 1, flexShrink: 1, flexBasis: 0, paddingRight: 8 },
  qty: { width: 56, textAlign: "right" },
  price: { width: 84, textAlign: "right" },
  amount: { width: 76, textAlign: "right", fontFamily: "Helvetica-Bold" },
  headText: { fontSize: 8, fontFamily: "Helvetica-Bold", letterSpacing: 1 },
  sums: { marginLeft: "auto", width: 220, marginTop: 8 },
  sumRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingTop: 6, marginTop: 2, borderTopWidth: 1, borderTopColor: NAVY },
  totalText: { fontFamily: "Helvetica-Bold", fontSize: 13, lineHeight: 1.3 },
  footer: { position: "absolute", bottom: 28, left: 54, right: 54, fontSize: 8, color: GREY, textAlign: "center" },
});

function InvoiceDocument({ invoice, logoSrc }: { invoice: Invoice; logoSrc: string | null }) {
  return (
    <Document title={`Vesper invoice ${invoice.number}`} author={invoice.company.name} creator={invoice.company.name}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.top}>
          {logoSrc ? (
            // eslint-disable-next-line jsx-a11y/alt-text -- a PDF image, not an HTML one
            <Image src={logoSrc} style={styles.logo} />
          ) : (
            <View>
              <Text style={styles.brand}>VESPER</Text>
              <Text style={styles.brandSub}>LIGHTING</Text>
            </View>
          )}
          <View>
            <Text style={styles.title}>Invoice {invoice.number}</Text>
            <Text style={[styles.muted, { textAlign: "right" }]}>{invoice.issuedOn}</Text>
          </View>
        </View>
        <View style={styles.rule} />

        <View style={styles.columns}>
          <View style={styles.column}>
            <Text style={styles.heading}>BILLED TO</Text>
            {invoice.billedTo.name ? <Text style={{ fontFamily: "Helvetica-Bold" }}>{invoice.billedTo.name}</Text> : null}
            {invoice.billedTo.address ? <Text>{invoice.billedTo.address}</Text> : null}
          </View>
          <View style={styles.column}>
            <Text style={styles.heading}>FROM</Text>
            <Text style={{ fontFamily: "Helvetica-Bold" }}>{invoice.company.name}</Text>
            {invoice.company.address ? <Text>{invoice.company.address}</Text> : null}
            <Text>{invoice.company.phone}</Text>
            <Text>{invoice.company.email}</Text>
            {invoice.gstNumber ? <Text>GST {invoice.gstNumber}</Text> : null}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 11.5 }}>{invoice.packageName}</Text>
          {invoice.packageDescription ? <Text style={styles.muted}>{invoice.packageDescription}</Text> : null}
          <View style={[styles.tableHead, { marginTop: 10 }]}>
            <Text style={[styles.item, styles.headText]}>ITEM</Text>
            <Text style={[styles.qty, styles.headText]}>QTY</Text>
            <Text style={[styles.price, styles.headText]}>PRICE</Text>
            <Text style={[styles.amount, styles.headText]}>AMOUNT</Text>
          </View>
          {invoice.items.map((item, at) => (
            <View key={at} style={styles.row} wrap={false}>
              <View style={styles.item}>
                <Text>{item.description}</Text>
                {item.detail ? <Text style={[styles.muted, { fontSize: 9 }]}>{item.detail}</Text> : null}
              </View>
              <Text style={styles.qty}>{item.quantity}</Text>
              <Text style={styles.price}>{pdfText(item.price)}</Text>
              <Text style={styles.amount}>{pdfText(item.amount)}</Text>
            </View>
          ))}
          <View style={styles.sums}>
            {invoice.gst ? (
              <>
                <View style={styles.sumRow}>
                  <Text>Subtotal</Text>
                  <Text>{invoice.subtotal}</Text>
                </View>
                <View style={styles.sumRow}>
                  <Text>GST</Text>
                  <Text>{invoice.gst}</Text>
                </View>
              </>
            ) : null}
            <View style={styles.totalRow}>
              <Text style={styles.totalText}>{invoice.paidOn ? "Total" : "Amount due"}</Text>
              <Text style={styles.totalText}>{invoice.total}</Text>
            </View>
          </View>
        </View>

        <View style={styles.section} wrap={false}>
          {invoice.paidOn ? (
            <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 12 }}>{paidLine(invoice.paidOn)}</Text>
          ) : (
            <>
              {invoice.terms ? <Text style={{ fontFamily: "Helvetica-Bold" }}>{invoice.terms}</Text> : null}
              {invoice.ways.length > 0 ? (
                <View style={{ marginTop: 8 }}>
                  <Text style={{ fontFamily: "Helvetica-Bold", marginBottom: 2 }}>How to pay</Text>
                  {invoice.ways.map((way) => (
                    <Text key={way.kind} style={{ marginBottom: 2 }}>
                      <Text style={{ fontFamily: "Helvetica-Bold" }}>{way.title}: </Text>
                      {way.text}
                    </Text>
                  ))}
                </View>
              ) : null}
            </>
          )}
          <Text style={[styles.muted, { marginTop: 12, fontSize: 9 }]}>
            Your 10-year warranty started on {invoice.warrantyStart}. Thank you for choosing {thanksName(invoice.company.name)}.
          </Text>
        </View>

        <Text style={styles.footer} fixed>
          {invoice.company.name} · {invoice.company.phone} · {invoice.company.email}
          {invoice.gstNumber ? ` · GST ${invoice.gstNumber}` : ""}
        </Text>
      </Page>
    </Document>
  );
}

export async function invoicePdf(invoice: Invoice): Promise<Buffer> {
  return renderToBuffer(<InvoiceDocument invoice={invoice} logoSrc={await logoData()} />);
}
