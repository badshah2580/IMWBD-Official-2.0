export interface AppAdsConfig {
  enabled: boolean;
  /** 8-second interstitial ad shown before Content Page and at start of Download flow */
  interstitialCode: string;
  interstitialLink: string;
  /** Step 1 (10s countdown) ad page before download */
  step1Code: string;
  step1Link: string;
  /** Step 2 (10s countdown) ad page before download */
  step2Code: string;
  step2Link: string;
  /** Step 3 (10s countdown) ad page before download */
  step3Code: string;
  step3Link: string;
  /** Comma/newline separated extra shortener or ad-stage domains allowed to show ads inside the download viewer */
  shortenerDomains: string;
  updatedAt: number;
}

export const DEFAULT_APP_ADS: AppAdsConfig = {
  enabled: false,
  interstitialCode: '',
  interstitialLink: '',
  step1Code: '',
  step1Link: '',
  step2Code: '',
  step2Link: '',
  step3Code: '',
  step3Link: '',
  shortenerDomains: '',
  updatedAt: 0,
};
