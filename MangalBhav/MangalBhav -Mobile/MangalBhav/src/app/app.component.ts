import { Component, NgZone, OnDestroy } from '@angular/core';
import { Platform, NavController } from '@ionic/angular';
import { Storage } from '@ionic/storage-angular';
import { Capacitor } from '@capacitor/core';
import { Router, NavigationEnd } from '@angular/router';
import { App } from '@capacitor/app';
import { FirebaseAnalytics } from '@capacitor-firebase/analytics';
import { filter } from 'rxjs';
import { NotificationSoundService } from './services/notification-sound.service';
import { ApiNU } from '../providers';   // ← adjust path to match your project structure
import { LocationTrackingService } from 'src/providers/api/locationservice';

declare let gtag: Function;

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnDestroy {
  lblMessage: string = 'Please waiting, setting up!';

  showAppBanner = false;
  storeUrl = '';

  readonly PLAY_URL = 'https://play.google.com/store/apps/details?id=mobile.mangalbhav.com';
  readonly APPSTORE_URL = 'https://apps.apple.com/in/app/mangal-bhav/id6764030842';

  // ── Global unread-count polling ──
  private unreadPollHandle: any = null;
  private readonly UNREAD_POLL_MS = 5000;
  private prevUnreadCount: number | null = null; // null = not fetched yet
  private userDetails: any;

  constructor(
    private locationTrackingService: LocationTrackingService,
    private router: Router,
    private platform: Platform,
    private storage: Storage,
    public routerCtrl: NavController,
    private ngZone: NgZone,
    private soundService: NotificationSoundService,
    private apinu: ApiNU
  ) {
    this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: NavigationEnd) => {
        gtag('event', 'page_view', {
          page_path: event.urlAfterRedirects,
          send_to: ['G-TPZZLB33ZY', 'G-WMGSH5QEPF']
        });

        this.trackPageVisit(event.urlAfterRedirects);
      });

  }
  ngOnInit() {
    this.initializeApp();
    this.setupDeepLinks();
    this.initAnalytics();
    this.checkAppBanner();
  }

  // NEW — polls unread count app-wide (any screen), rings on increase
  private async startGlobalUnreadPolling() {
    this.userDetails = await this.storage.get('account');
    if (!this.userDetails?.UserID) return; // not logged in, nothing to poll

    this.stopGlobalUnreadPolling();
    this.checkUnreadCount(); // initial fetch, sets baseline (no sound on first check)
    this.unreadPollHandle = setInterval(() => this.checkUnreadCount(), this.UNREAD_POLL_MS);
    this.locationTrackingService.start(Number(this.userDetails.UserID));
  }

  private checkUnreadCount() {
    this.apinu.postUrlData(
      'GetUnreadNotificationCount?userID=' + Number(this.userDetails.UserID), null
    ).subscribe((res: any) => {
      const currentCount = res[0]?.UnreadCount ?? 0;

      if (this.prevUnreadCount !== null && currentCount > this.prevUnreadCount) {
        this.ngZone.run(() => this.soundService.play());
      }

      this.prevUnreadCount = currentCount;
    });
  }

  private stopGlobalUnreadPolling() {
    if (this.unreadPollHandle) {
      clearInterval(this.unreadPollHandle);
      this.unreadPollHandle = null;
    }
  }

  ngOnDestroy() {
    this.stopGlobalUnreadPolling();
    this.locationTrackingService.stop(); // add

  }

  // NEW
  private checkAppBanner() {
    if (Capacitor.isNativePlatform()) return;

    const ua = navigator.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const isiOS = /iPhone|iPad|iPod/i.test(ua);

    if (!isAndroid && !isiOS) return;
    if (sessionStorage.getItem('appBannerDismissed')) return;

    this.storeUrl = isAndroid ? this.PLAY_URL : this.APPSTORE_URL;
    this.showAppBanner = true;
  }

  // NEW
  dismissAppBanner() {
    this.showAppBanner = false;
    sessionStorage.setItem('appBannerDismissed', '1');
  }

  async setupDeepLinks() {
    App.addListener('appUrlOpen', (event) => {
      console.log('Deep Link:', event.url);
      this.ngZone.run(() => this.handleIncomingUrl(event.url));
    });

    const launchUrl = await App.getLaunchUrl();
    if (launchUrl?.url) {
      console.log('Launch URL:', launchUrl.url);
      this.ngZone.run(() => this.handleIncomingUrl(launchUrl.url));
    }
  }

  private handleIncomingUrl(rawUrl: string) {
    const url = new URL(rawUrl);
    const target = url.pathname + url.search;
    this.router.navigateByUrl(target);
  }

  async initAnalytics() {
    if (!Capacitor.isNativePlatform()) return; // skip on web
    await FirebaseAnalytics.setEnabled({ enabled: true });
    await FirebaseAnalytics.logEvent({ name: 'app_started' });
  }

  async initializeApp() {
    await this.platform.ready();
    await this.storage.create();
    const accountValue = await this.storage.get('account');

    this.startGlobalUnreadPolling();
  }


  private lastTrackedPage: string = '';
  private lastTrackedPageTime: number = 0;

  private trackPageVisit(url: string): void {

    const pageName = this.getPageName(url);

    if (!pageName) {
      return;
    }

    // Prevent accidental duplicate NavigationEnd events
    const now = Date.now();

    if (
      this.lastTrackedPage === pageName &&
      now - this.lastTrackedPageTime < 500
    ) {
      return;
    }

    this.lastTrackedPage = pageName;
    this.lastTrackedPageTime = now;

    this.storage.get('account').then((account: any) => {

      const isLoggedIn = !!account?.UserID;

      const params =
        `PageName=${encodeURIComponent(pageName)}` +
        `&IsLoggedIn=${isLoggedIn}`;

      this.apinu.postUrlData(
        'AppPageVisitCountIncrement?' + params,
        null
      ).subscribe({
        error: (err: any) => {
          console.error('Page visit tracking failed:', err);
        }
      });

    });
  }

  private getPageName(url: string): string {

    const cleanUrl = url
      .split('?')[0]
      .split('#')[0]
      .replace(/^\/+|\/+$/g, '');

    const pageMap: { [key: string]: string } = {

      'privacypolicy': 'Privacy Policy',
      'login': 'Login',
      'home': 'Home',
      'otpPage': 'OTP',
      'tabs': 'Tabs',
      'ChangePassword': 'Change Password',

      'jajmandashboard': 'Jajman Dashboard',
      'guest-home': 'Guest Home',

      'addproduct': 'Add Product',
      'placeorder': 'Place Order',

      'user-profile': 'User Profile',
      'location': 'Location',
      'yajman-booking': 'Yajman Booking',
      'booking': 'Booking',

      'services': 'Services',
      'panditservice': 'Pandit Services',
      'book-pooja': 'Book Pooja',

      'find-pandit': 'Find Pandit',
      'open-find-pandit': 'Open Find Pandit',
      'panditchatreport': 'Pandit Chat Report',

      'adminusersignupreport': 'Admin User Signup Report',

      'sendbulksupportmessage': 'Send Bulk Support Message',
      'adminbroadcastinsert': 'Admin Broadcast Insert',

      'open-community-page': 'Open Community',
      'adminreports': 'Admin Reports',
      'analytics': 'Analytics',
      'adminpanchanginsert': 'Admin Panchang Insert',

      'pandit-list': 'Pandit List',
      'digital-card': 'Digital Card',
      'india-festival': 'India Festival',

      'feed': 'Feed Details',

      'loggedin-home': 'Logged In Home',
      'mangalmart': 'Mangal Mart',
      'orderlist': 'Order List',
      'loggedin-panditsearch': 'Logged In Pandit Search',

      'top-rated': 'Top Rated',

      'pending-pooja': 'Pending Pooja',
      'Cancelled-pooja': 'Cancelled Pooja',
      'notifications': 'Notifications',
      'requested-pooja': 'Requested Pooja',

      'today-pooja': 'Today Pooja',
      'upcoming-pooja': 'Upcoming Pooja',
      'completed-pooja': 'Completed Pooja',

      'adminservicecinsertupdate': 'Admin Service Insert Update',

      'upcoming-booking': 'Upcoming Booking',
      'completed-booking': 'Completed Booking',

      'my-mandirs': 'My Mandirs',
      'admin-event-verification': 'Admin Event Verification',

      'myfamily': 'My Family',
      'familymandirpendingapproval': 'Family Mandir Pending Approval',

      'allchats': 'All Chats',
      'chatbox': 'Chat Box',
      'appnotificatio': 'App Notification',

      'languagechange': 'Language Change',
      'openlanguagechange': 'Open Language Change',

      'openfindmandir': 'Open Find Mandir',

      'admindashboard': 'Admin Dashboard',
      'mandirinsertupdate': 'Mandir Insert Update',

      'mandirfulldetails': 'Mandir Full Details',
      'panditfulldetails': 'Pandit Full Details',

      'deleteaccount': 'Delete Account',
      'mytransaction': 'My Transaction',
      'mandirledger': 'Mandir Ledger'
    };

    // Direct match
    if (pageMap[cleanUrl]) {
      return pageMap[cleanUrl];
    }

    // Handle routes with parameters
    // Example:
    // placeorder/123       -> Place Order
    // feed/456             -> Feed Details
    // digital-card/123     -> Digital Card
    // open-find-pandit/12  -> Find Pandit Detail
    // mandirfulldetails/5  -> Mandir Full Details

    const firstPart = cleanUrl.split('/')[0];

    if (firstPart === 'placeorder') {
      return 'Place Order';
    }

    if (firstPart === 'open-find-pandit') {

      const parts = cleanUrl.split('/');

      if (parts.length > 1 && parts[1]) {
        return 'Find Pandit Detail';
      }

      return 'Open Find Pandit';
    }

    if (firstPart === 'digital-card') {
      return 'Digital Card';
    }

    if (firstPart === 'feed') {
      return 'Feed Details';
    }

    if (firstPart === 'mandirfulldetails') {
      return 'Mandir Full Details';
    }

    // Unknown route
    return '';
  }
}