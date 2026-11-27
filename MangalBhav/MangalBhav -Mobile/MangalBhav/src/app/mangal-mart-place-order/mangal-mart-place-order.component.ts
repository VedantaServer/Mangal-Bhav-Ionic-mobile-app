import { CommonModule } from '@angular/common';
import { Component, NgZone, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule, NavController, ToastController } from '@ionic/angular';
import { Storage } from '@ionic/storage-angular';
import { ActivatedRoute } from '@angular/router';
import { forkJoin } from 'rxjs';
import { Api, ApiNU } from 'src/providers';
declare const fbq: any;

export interface ProductOrder {
  OrderID?: number;
  OrderNo: string;
  FK_ProductID: number;
  Quantity: number;
  UnitPrice: number;
  SubTotal: number;
  ShippingCharge: number;
  Discount: number;
  TaxAmount: number;
  GrandTotal: number;
  UserID: number;
  CustomerName: string;
  MobileNumber: string;
  AlternateMobile: string;
  Email: string;
  Address: string;
  Landmark: string;
  City: string;
  State: string;
  Pincode: string;
  PaymentMethod: string;   // 'COD' | 'ONLINE'
  PaymentStatus: string;   // 'PENDING' | 'PAID'
  OrderStatus: string;
  OrderRemarks: string;
  ExpectedDeliveryDate: Date;
  DateAdded: Date;
  DateModified: Date;
}

@Component({
  selector: 'app-mangal-mart-place-order',
  templateUrl: './mangal-mart-place-order.component.html',
  styleUrls: ['./mangal-mart-place-order.component.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule]
})
export class MangalMartPlaceOrderComponent implements OnInit {

  productId!: number;
  Product: any = null;
  isLoadingProduct = true;
  productMainImageUrl: string | null = null;

  userDetails: any;
  isLoggedIn = false;

  quantity = 1;

  FREE_SHIPPING_THRESHOLD = 499;
  FLAT_SHIPPING_CHARGE = 49;

  Order: ProductOrder = this.emptyOrder();

  isPlacingOrder = false;
  orderPlaced = false;
  placedOrderNo = '';
  placedOrderId = 0;
  placedPaymentId = '';

  constructor(
    public routerCtrl: NavController,
    public api: Api,
    public apinu: ApiNU,
    private route: ActivatedRoute,
    private toastCtrl: ToastController,
    private storage: Storage,
    private zone: NgZone,
  ) { }

  async ngOnInit() {
    this.productId = Number(this.route.snapshot.paramMap.get('productId')) || 0;

    this.userDetails = await this.storage.get('account');
    const loggedInFlag = await this.storage.get('IsUserLoggedIn');
    this.isLoggedIn = loggedInFlag === 'true' && !!this.userDetails?.UserID;

    this.prefillFromAccount();

    if (this.productId > 0) {
      this.loadProduct();
    } else {
      this.isLoadingProduct = false;
    }
  }

  private emptyOrder(): ProductOrder {
    return {
      OrderNo: '',
      FK_ProductID: 0,
      Quantity: 1,
      UnitPrice: 0,
      SubTotal: 0,
      ShippingCharge: 0,
      Discount: 0,
      TaxAmount: 0,
      GrandTotal: 0,
      UserID: 0,
      CustomerName: '',
      MobileNumber: '',
      AlternateMobile: '',
      Email: '',
      Address: '',
      Landmark: '',
      City: '',
      State: '',
      Pincode: '',
      PaymentMethod: 'COD',
      PaymentStatus: 'PENDING',
      OrderStatus: 'PENDING',
      OrderRemarks: '',
      ExpectedDeliveryDate: this.addDays(new Date(), 5),
      DateAdded: new Date(),
      DateModified: new Date()
    };
  }

  private prefillFromAccount() {
    if (!this.userDetails) return;

    this.Order.UserID = this.userDetails.UserID ?? 0;
    this.Order.CustomerName = this.userDetails.FullName ?? '';
    this.Order.MobileNumber = this.userDetails.LoginID ?? '';
    this.Order.Email = this.userDetails.Email ?? '';
  }

  // ── LOAD PRODUCT ─────────────────────────────────────────

  loadProduct() {
    this.isLoadingProduct = true;

    this.apinu
      .postUrlData(`ProductSelectByQuery?Query=ProductID=${this.productId}`, null)
      .subscribe({
        next: (res: any) => {
          this.Product = res?.ProductList?.[0] ?? null;
          this.isLoadingProduct = false;

          if (!this.Product) return;

          this.Order.FK_ProductID = this.Product.ProductID;
          this.Order.UnitPrice = this.Product.SellingPrice;

          this.recalculateTotals();
          this.loadMainImage();
        },
        error: () => {
          this.isLoadingProduct = false;
          this.showToast('Unable to load product details.');
        }
      });
  }

  loadMainImage() {
    if (!this.Product?.MainImage) return;

    this.api.getImage('DownloadImages', {
      imageName: this.Product.MainImage,
      imagePurpose: 'ProductImage'
    }).subscribe((blob: any) => {
      this.productMainImageUrl = URL.createObjectURL(blob);
    });
  }

  // ── QUANTITY ─────────────────────────────────────────────

  get maxQuantity(): number {
    const stock = this.Product?.StockQuantity;
    return (stock && stock > 0) ? stock : 10;
  }

  increaseQty() {
    if (this.quantity < this.maxQuantity) {
      this.quantity++;
      this.recalculateTotals();
    }
  }

  decreaseQty() {
    if (this.quantity > 1) {
      this.quantity--;
      this.recalculateTotals();
    }
  }

  onQuantityChange() {
    if (!this.quantity || this.quantity < 1) this.quantity = 1;
    if (this.quantity > this.maxQuantity) this.quantity = this.maxQuantity;
    this.recalculateTotals();
  }

  // ── PAYMENT METHOD ───────────────────────────────────────

  selectPaymentMethod(method: 'COD' | 'ONLINE') {
    if (this.isPlacingOrder) return; // don't allow switching mid-payment
    this.Order.PaymentMethod = method;
  }

  // ── PRICING ──────────────────────────────────────────────

  recalculateTotals() {
    if (!this.Product) return;

    const mrp = Number(this.Product.MRP) || 0;
    const sellingPrice = Number(this.Product.SellingPrice) || 0;
    const qty = Number(this.quantity) || 1;

    this.Order.Quantity = qty;
    this.Order.UnitPrice = sellingPrice;
    this.Order.SubTotal = +(mrp * qty).toFixed(2);
    this.Order.Discount = +((mrp - sellingPrice) * qty).toFixed(2);

    const sellingTotal = sellingPrice * qty;

    this.Order.ShippingCharge =
      sellingTotal >= this.FREE_SHIPPING_THRESHOLD
        ? 0
        : this.FLAT_SHIPPING_CHARGE;

    this.Order.TaxAmount = 0;

    this.Order.GrandTotal = +(
      this.Order.SubTotal -
      this.Order.Discount +
      this.Order.ShippingCharge +
      this.Order.TaxAmount
    ).toFixed(2);
  }

  // ── ORDER NUMBER ─────────────────────────────────────────

  private generateOrderNo(): string {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `MM${y}${m}${d}${rand}`;
  }

  private addDays(date: Date, days: number): Date {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  // ── VALIDATION ───────────────────────────────────────────

  private validate(): string | null {
    if (!this.Order.CustomerName?.trim()) return 'Please enter your name';
    if (!this.Order.MobileNumber?.trim() || this.Order.MobileNumber.trim().length !== 10)
      return 'Please enter a valid 10-digit mobile number';
    if (!this.Order.Address?.trim()) return 'Please enter your delivery address';
    if (!this.Order.City?.trim()) return 'Please enter your city';
    if (!this.Order.State?.trim()) return 'Please enter your state';
    if (!this.Order.Pincode?.trim() || this.Order.Pincode.trim().length !== 6)
      return 'Please enter a valid 6-digit pincode';
    return null;
  }

  // ── SUBMIT ───────────────────────────────────────────────

  async submitOrder() {
    if (this.isPlacingOrder) return;

    const validationError = this.validate();
    if (validationError) {
      return this.showToast(validationError, 'warning');
    }

    this.isPlacingOrder = true;

    if (this.isLoggedIn && this.Order.UserID > 0) {
      this.finalizeOrder();
    } else {
      this.registerGuestThenOrder();
    }
  }

  /** Not logged in: check if mobile already has an account, else create one, then log in */
  private registerGuestThenOrder() {
    const mobile = this.Order.MobileNumber.trim();

    this.apinu.postUrlData(`UsersNUSelectByQuery?Query=LoginID=${mobile}`, null).subscribe({
      next: (res: any) => {
        if (res?.UserList?.length > 0) {
          this.loginAndFinalize(mobile);
        } else {
          this.createGuestUser(mobile);
        }
      },
      error: () => {
        this.isPlacingOrder = false;
        this.showToast('Something went wrong. Please try again.', 'danger');
      }
    });
  }

  private createGuestUser(mobile: string) {
    const userBody = {
      TenantID: Number(1),
      Role: 'BHAKT', // Yajman
      LoginID: String(mobile),
      PasswordHash: String('Pass@123'),
      IsLocked: Boolean(0),
      Status: String('ACTIVE'),
      LastLoginAt: new Date(),
      PasswordChangedAt: new Date(),
      DateAdded: new Date(),
      DateModified: new Date(),
      UpdatedByUser: String(mobile)
    };

    this.apinu.postUrlData('UsersInsert', userBody).subscribe({
      next: (res: any) => {
        const newUserID = res?.UserID;

        const profileBody = {
          profileID: 0, tenantID: 1, userID: newUserID,
          fullName: this.Order.CustomerName || '',
          dOB: new Date().toISOString(),
          gender: '',
          phoneNumber: String(mobile),
          email: this.Order.Email || '',
          experienceYears: 0,
          bio: '',
          languages: '',
          basePrice: 0,
          profilePhotoUrl: '',
          verificationStatus: 'APPROVED',
          AddressLine1: this.Order.Address || '',
          AddressLine2: this.Order.Landmark || '',
          City: this.Order.City || '',
          State: this.Order.State || '',
          PinCode: this.Order.Pincode || '',
          Lat: '', Longitude: '',
          isActive: Boolean(1),
          Specializations: '', Category: '',
          dateAdded: new Date().toISOString(),
          dateModified: new Date().toISOString(),
          updatedByUser: ''
        };

        this.apinu.postUrlData('ProfilesInsert', profileBody).subscribe({
          next: () => this.loginAndFinalize(mobile),
          error: () => this.loginAndFinalize(mobile) // profile failure shouldn't block the order
        });
      },
      error: () => {
        this.isPlacingOrder = false;
        this.showToast('Unable to create your account. Please try again.', 'danger');
      }
    });
  }

  private loginAndFinalize(mobile: string) {
    this.apinu.postUrlData(`VedantaLogin?UserName=${mobile}`, null).subscribe({
      next: async (res: any) => {
        if (res?.UserID) {
          await this.storage.set('account', res);
          await this.storage.set('IsUserLoggedIn', 'true');
          await this.storage.set('Language', res.Languages);

          this.userDetails = res;
          this.isLoggedIn = true;
          this.Order.UserID = res.UserID;

          this.finalizeOrder();
        } else {
          this.isPlacingOrder = false;
          this.showToast('Login failed. Please try again.', 'danger');
        }
      },
      error: () => {
        this.isPlacingOrder = false;
        this.showToast('Login failed. Please try again.', 'danger');
      }
    });
  }

  ionViewDidEnter() {
    if (typeof fbq === 'function') {
      fbq('track', 'Lead');
    }
  }

  // ── FINALIZE: route to COD or Razorpay ───────────────────

  private finalizeOrder() {
    this.Order.OrderNo = this.generateOrderNo();
    this.Order.DateAdded = new Date();
    this.Order.DateModified = new Date();

    if (this.Order.PaymentMethod === 'ONLINE') {
      // Order is inserted only AFTER payment is verified (same as booking page)
      this.startOnlinePayment();
    } else {
      this.Order.PaymentStatus = 'PENDING';
      this.Order.OrderStatus = 'PENDING';
      this.insertOrder();
    }
  }

  // ── RAZORPAY ─────────────────────────────────────────────

  private startOnlinePayment() {
    const amountPaise = Math.round(Number(this.Order.GrandTotal) * 100);

    if (!amountPaise || amountPaise <= 0) {
      this.isPlacingOrder = false;
      this.showToast('Invalid order amount.', 'danger');
      return;
    }

    if (typeof (window as any).Razorpay !== 'function') {
      this.isPlacingOrder = false;
      this.showToast('Payment gateway is not available. Please choose Cash on Delivery.', 'danger');
      return;
    }

    forkJoin({
      orderRes: this.apinu.postUrlData(`getRazorPayUniqueOrderID?amount=${amountPaise}`, null),
      keyRes: this.apinu.postUrlData(
        `MasterDataSelectByQuery?tenantID=-1&Query=${`domain='RazorPay' and identifier='publictoken'`}`,
        null
      )
    }).subscribe({
      next: ({ orderRes, keyRes }: any) => {
        const rzpOrderId = orderRes?.orderID;
        const key = keyRes?.MasterDataList?.[0]?.Description;

        if (!rzpOrderId || !key) {
          this.isPlacingOrder = false;
          this.showToast('Unable to start payment. Please try again.', 'danger');
          return;
        }

        this.openRazorpay(key, rzpOrderId, amountPaise);
      },
      error: () => {
        this.isPlacingOrder = false;
        this.showToast('Unable to start payment. Please try again.', 'danger');
      }
    });
  }

  private openRazorpay(key: string, rzpOrderId: string, amountPaise: number) {
    const options: any = {
      key,
      amount: amountPaise,
      currency: 'INR',
      name: 'Mangal Bhav',
      description: `Mangal Mart – ${this.Product?.ProductName || 'Order'} (${this.Order.OrderNo})`,
      image: 'https://app.mangalbhav.com/assets/mangalbhavlogo1.jpeg',
      order_id: rzpOrderId,
      webview_intent: true,

      // Razorpay callbacks run outside Angular's zone → wrap in zone.run
      // so the success screen / button state actually re-render.
      handler: (response: any) => {
        this.zone.run(() => this.verifyAndPlaceOrder(response));
      },

      prefill: {
        name: this.Order.CustomerName,
        contact: this.Order.MobileNumber,
        email: this.Order.Email || ''
      },
      notes: {
        orderNo: this.Order.OrderNo,
        product: this.Product?.ProductName || '',
        quantity: String(this.Order.Quantity)
      },
      theme: { color: '#FF9500' },
      modal: {
        ondismiss: () => {
          this.zone.run(() => {
            if (this.orderPlaced) return;
            this.isPlacingOrder = false;
            this.showToast('Payment cancelled. Your order was not placed.', 'warning');
          });
        }
      }
    };

    const rzp = new (window as any).Razorpay(options);

    rzp.on('payment.failed', (resp: any) => {
      this.zone.run(() => {
        this.isPlacingOrder = false;
        this.showToast(resp?.error?.description || 'Payment failed. Please try again.', 'danger');
      });
    });

    rzp.open();
  }

  private verifyAndPlaceOrder(response: any) {
    const paymentId = response.razorpay_payment_id;
    const rzpOrderId = response.razorpay_order_id;
    const signature = response.razorpay_signature;

    this.apinu.postUrlData(
      `verifyRazorPayPayment?paymentId=${paymentId}&orderId=${rzpOrderId}&signature=${signature}`,
      null
    ).subscribe({
      next: (verifyRes: any) => {
        if (verifyRes?.success) {
          this.Order.PaymentStatus = 'PAID';
          this.Order.OrderStatus = 'PENDING'; // still needs dispatch; change to 'CONFIRMED' if your admin flow expects it
          this.insertOrder(paymentId, rzpOrderId);
        } else {
          this.isPlacingOrder = false;
          this.showToast('Payment verification failed. Your order was not placed.', 'danger');
        }
      },
      error: () => {
        this.isPlacingOrder = false;
        this.showToast(`Verification error. Please contact support with Payment ID: ${paymentId}`, 'danger');
      }
    });
  }

  // ── INSERT ORDER (shared by COD + ONLINE) ────────────────

  private insertOrder(paymentId?: string, rzpOrderId?: string) {
    this.apinu.postUrlData('ProductOrderInsert', this.Order).subscribe({
      next: (res: any) => {
        const orderId = res?.OrderID ?? 0;

        if (paymentId) {
          if (!orderId || orderId <= 0) {
            this.isPlacingOrder = false;
            this.showToast(`Payment received but order could not be saved. Please contact support with Payment ID: ${paymentId}`, 'danger');
            return;
          }
          this.insertTransaction(orderId, paymentId, rzpOrderId || '');
        }

        this.onOrderSuccess(orderId, paymentId);
      },
      error: () => {
        this.isPlacingOrder = false;
        if (paymentId) {
          this.showToast(`Payment received but order could not be saved. Please contact support with Payment ID: ${paymentId}`, 'danger');
        } else {
          this.showToast('Something went wrong placing your order. Please try again.', 'danger');
        }
      }
    });
  }

  /** Same MandirTransactions table the booking page uses */
  private insertTransaction(orderId: number, paymentId: string, rzpOrderId: string) {
    const txn = {
      TenantID: 1,
      MandirID: 0,
      UserID: orderId,                      // mirrors booking page (stores ref ID here)
      TransactionType: 'MangalMart',
      ServiceName: this.Product?.ProductName || '',
      DonorName: this.Order.CustomerName,
      Phone: this.Order.MobileNumber,
      Amount: String(this.Order.GrandTotal),
      PaymentMode: 'Razorpay',
      OrderID: rzpOrderId,
      UniqueReferenceNo: paymentId,
      PaymentStatus: 'Success',
      PaymentGatewayResponse: '',
      Remarks: `Mangal Mart order ${this.Order.OrderNo} (OrderID: ${orderId})`,
      DateAdded: new Date(),
      DateModified: new Date(),
      UpdatedByUser: this.Order.CustomerName,
    };

    // Order is already saved — a failure here shouldn't undo the success screen
    this.apinu.postUrlData('MandirTransactionsInsert', txn).subscribe({
      error: (err: any) => console.error('MandirTransactionsInsert failed for order', orderId, err)
    });
  }

  private onOrderSuccess(orderId: number, paymentId?: string) {
    this.isPlacingOrder = false;
    this.orderPlaced = true;
    this.placedOrderId = orderId;
    this.placedOrderNo = this.Order.OrderNo;
    this.placedPaymentId = paymentId || '';
    this.showToast(
      paymentId ? 'Payment successful, order placed 🙏' : 'Order placed successfully 🙏',
      'success'
    );
  }

  goBackToMart() {
    this.routerCtrl.navigateRoot('/tabs/tab1');
  }

  // ── TOAST ────────────────────────────────────────────────

  async showToast(message: string, color = 'warning') {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2200,
      position: 'bottom',
      cssClass: 'mangal-toast',
      color,
    });
    await toast.present();
  }
}