export interface CustomerAppointmentPurchaseView {
  organizationId:string;viewerUserId:string;viewerSessionId:string;appointmentId:string;appointmentStatus:string;
  totalAmount:string|null;currency:string|null;
  state:'UNPAID'|'AWAITING_APPROVAL'|'NO_PAYMENT_REQUIRED'|'NOT_PAYABLE'|'PENDING'|'PAID'|'CANCELLED'|'REVIEW';
  canStart:boolean;message:string;
  receipt:null|{checkoutSessionId:string;invoiceId:string;status:string;invoiceStatus:string;
    totalAmount:string;currency:string;outstandingAmount:string;capturedAmount:string;refundedAmount:string;
    paymentCode:string;canPay:boolean;requiresReview:boolean;fulfilled:boolean};
  qrUrl:string|null;bankInfo:null|{bankCode:string;bankAccount:string};
}
