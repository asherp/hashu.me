import { beforeEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import { useWelcomeStore, WELCOME_SLIDES } from "src/stores/welcome";
import { useSettingsStore } from "src/stores/settings";
import { POOL_PRESETS } from "src/js/hashu-redeem";

describe("onboarding slides", () => {
  beforeEach(() => {
    useWelcomeStore().resetWelcome();
  });

  it("shows the pool step right after the mines, and it can be skipped", () => {
    const welcome = useWelcomeStore();
    welcome.goToNextSlide();
    expect(welcome.currentSlide).toBe(WELCOME_SLIDES.pwa);
    welcome.setPath("recover");
    welcome.setCurrentSlide(WELCOME_SLIDES.mints);
    welcome.goToNextSlide();
    expect(welcome.currentSlide).toBe(WELCOME_SLIDES.pool);
    expect(welcome.canProceed).toBe(true);
    welcome.goToNextSlide();
    expect(welcome.currentSlide).toBe(WELCOME_SLIDES.restore);
  });

  it("ends the new path on the pool and the recover path on restore", () => {
    const welcome = useWelcomeStore();
    welcome.setPath("new");
    welcome.setCurrentSlide(WELCOME_SLIDES.mints);
    expect(welcome.isLastSlide).toBe(false);
    welcome.setCurrentSlide(WELCOME_SLIDES.pool);
    expect(welcome.isLastSlide).toBe(true);
    welcome.setPath("recover");
    expect(welcome.isLastSlide).toBe(false);
    welcome.setCurrentSlide(WELCOME_SLIDES.restore);
    expect(welcome.isLastSlide).toBe(true);
  });

  it("needs a path on the choice slide and a checked seed after it", () => {
    const welcome = useWelcomeStore();
    welcome.setCurrentSlide(WELCOME_SLIDES.choice);
    expect(welcome.canProceed).toBe(false);
    welcome.setPath("new");
    expect(welcome.canProceed).toBe(true);
    welcome.setCurrentSlide(WELCOME_SLIDES.seed);
    expect(welcome.canProceed).toBe(false);
    welcome.validateSeedPhrase();
    expect(welcome.canProceed).toBe(true);
  });
});

describe("pool settings", () => {
  it("defaults to the first preset with no worker", () => {
    const settings = useSettingsStore();
    expect(settings.hashuPoolId).toBe(POOL_PRESETS[0].id);
    expect(settings.hashuWorkerName).toBe("");
  });

  it("saves the pool and worker to local storage", async () => {
    const settings = useSettingsStore();
    settings.hashuPoolId = "braiins";
    settings.hashuWorkerName = "alice.hashu";
    await nextTick();
    expect(localStorage.getItem("hashu.settings.poolId")).toBe("braiins");
    expect(localStorage.getItem("hashu.settings.workerName")).toBe(
      "alice.hashu"
    );
  });
});

describe("wallets made at a checkout", () => {
  beforeEach(() => {
    useWelcomeStore().resetWelcome();
  });

  it("skips onboarding, then finishes it from the seed", () => {
    const welcome = useWelcomeStore();
    welcome.startFromCheckout();
    expect(welcome.showWelcome).toBe(false);
    expect(welcome.termsAccepted).toBe(true);
    expect(welcome.onboardingPath).toBe("new");
    expect(welcome.setupDeferred).toBe(true);
    welcome.resumeSetup();
    expect(welcome.showWelcome).toBe(true);
    expect(welcome.currentSlide).toBe(WELCOME_SLIDES.seed);
    // Its wallet holds hashes: no going back to pick another.
    expect(welcome.canGoPrev).toBe(false);
    welcome.setCurrentSlide(WELCOME_SLIDES.mints);
    expect(welcome.canGoPrev).toBe(true);
  });

  it("is done when setup closes", () => {
    const welcome = useWelcomeStore();
    welcome.startFromCheckout();
    welcome.closeWelcome();
    expect(welcome.setupDeferred).toBe(false);
    expect(welcome.showWelcome).toBe(false);
  });
});
