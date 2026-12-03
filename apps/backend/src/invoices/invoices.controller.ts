import {
  Controller,
  Get,
  Header,
  Param,
  ParseIntPipe,
  Request,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { Throttle } from "@nestjs/throttler";
import { ApiBearerAuth, ApiProduces, ApiTags } from "@nestjs/swagger";
import { InvoicesService } from "./invoices.service";

export function invoiceFile(number: string, pdf: Buffer) {
  return new StreamableFile(pdf, {
    type: "application/pdf",
    disposition: `attachment; filename="Genyxo-invoice-${number}.pdf"`,
    length: pdf.length,
  });
}

@ApiTags("billing")
@ApiBearerAuth()
@UseGuards(AuthGuard("jwt"))
@Controller("billing")
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  /** The buyer's own invoice for a paid purchase, as a PDF. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get("purchases/:id/invoice")
  @ApiProduces("application/pdf")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async invoice(@Request() req, @Param("id", ParseIntPipe) id: number) {
    const { invoice, pdf } = await this.invoices.pdfFor(req.user.id, id);
    return invoiceFile(invoice.number, pdf);
  }
}
