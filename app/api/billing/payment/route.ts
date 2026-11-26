import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiViewer } from "@/lib/auth";
import { appOrigin } from "@/lib/app-url";
import { activateOneTimeAccess } from "@/lib/billing";
import { createTransparentPayment, type MpPayment } from "@/lib/mp";

export const dynamic = "force-dynamic";

const onlyDigits = (value: string) => value.replace(/\D/g, "");

const documentFields = {
  docType: z.enum(["CPF", "CNPJ"]),
  docNumber: z
    .string()
    .transform(onlyDigits)
    .refine((value) => value.length >= 11 && value.length <= 14, "invalid_document"),
};

const payloadSchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("pix"),
    ...documentFields,
  }),
  z.object({
    method: z.literal("boleto"),
    ...documentFields,
    firstName: z.string().trim().min(1).max(60),
    lastName: z.string().trim().min(1).max(60),
    zipCode: z.string().transform(onlyDigits).refine((value) => value.length === 8, "invalid_zip"),
    streetName: z.string().trim().min(1).max(120),
    streetNumber: z.string().trim().min(1).max(20),
    neighborhood: z.string().trim().min(1).max(80),
    city: z.string().trim().min(1).max(80),
    federalUnit: z.string().trim().length(2).transform((value) => value.toUpperCase()),
  }),
  z.object({
    method: z.literal("card"),
    ...documentFields,
    token: z.string().min(1),
    paymentMethodId: z.string().min(1),
    issuerId: z.union([z.string(), z.number()]).optional(),
    installments: z.number().int().min(1).max(12).optional(),
  }),
]);

function paymentResponse(payment: MpPayment, method: string) {
  const transactionData = payment.point_of_interaction?.transaction_data;
  const boletoUrl = payment.transaction_details?.external_resource_url ?? transactionData?.ticket_url ?? null;

  return {
    payment_id: String(payment.id),
    status: payment.status,
    status_detail: payment.status_detail ?? null,
    method,
    qr_code: transactionData?.qr_code ?? null,
    qr_code_base64: transactionData?.qr_code_base64 ?? null,
    ticket_url: transactionData?.ticket_url ?? null,
    boleto_url: boletoUrl,
    barcode: payment.transaction_details?.barcode?.content ?? null,
    three_ds: payment.three_ds_info ?? null,
  };
}

export async function POST(request: Request) {
  const viewer = await getApiViewer();
  if (!viewer) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const email = viewer.user.email ?? viewer.profile.email;
  if (!email) return NextResponse.json({ error: "missing_email" }, { status: 400 });

  const parsed = payloadSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const data = parsed.data;
  const price = Number(viewer.settings.subscription_price.toFixed(2));
  const origin = appOrigin(request);
  const identification = { type: data.docType, number: data.docNumber };

  const common = {
    transaction_amount: price,
    description: "6point — 30 dias de acesso",
    external_reference: viewer.user.id,
    notification_url: `${origin}/api/webhooks/mercadopago`,
    metadata: { user_id: viewer.user.id, product: "6point-30d" },
  };

  let payload: Record<string, unknown>;
  if (data.method === "pix") {
    payload = {
      ...common,
      payment_method_id: "pix",
      payer: { email, identification },
    };
  } else if (data.method === "boleto") {
    payload = {
      ...common,
      payment_method_id: "bolbradesco",
      payer: {
        email,
        first_name: data.firstName,
        last_name: data.lastName,
        identification,
        address: {
          zip_code: data.zipCode,
          street_name: data.streetName,
          street_number: data.streetNumber,
          neighborhood: data.neighborhood,
          city: data.city,
          federal_unit: data.federalUnit,
        },
      },
    };
  } else {
    payload = {
      ...common,
      token: data.token,
      installments: data.installments ?? 1,
      payment_method_id: data.paymentMethodId,
      ...(data.issuerId !== undefined ? { issuer_id: data.issuerId } : {}),
      payer: { email, identification },
      // 3DS opcional: quando o emissor exige, o pagamento volta com
      // `pending_challenge` e a página exibe o challenge em um iframe.
      three_d_secure_mode: "optional",
      capture: true,
      binary_mode: false,
    };
  }

  try {
    const payment = await createTransparentPayment(payload, crypto.randomUUID());

    if (payment.status === "approved") {
      await activateOneTimeAccess(viewer.user.id, payment.id);
    }

    return NextResponse.json(paymentResponse(payment, data.method));
  } catch (error) {
    console.error("[billing/payment]", error);
    return NextResponse.json({ error: "payment_failed" }, { status: 502 });
  }
}
