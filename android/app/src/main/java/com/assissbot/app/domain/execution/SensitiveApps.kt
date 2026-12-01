package com.assissbot.app.domain.execution

/**
 * Single source of truth for app categories that change how Assissbot observes and acts.
 * Used by both the authorization policy and the perception layer, so they can never disagree.
 */
object SensitiveApps {

    /**
     * Payment / banking / UPI apps. Assissbot does NOT capture their screen content
     * (only that the app is open) and never drives them by screen control — protected
     * authentication and payment confirmation are handed to the user and the official app.
     */
    private val PRIVATE_PACKAGES = setOf(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "net.one97.paytm", "com.phonepe.app", "in.org.npci.upiapp", "com.mobikwik_new",
        "com.sbi.lotusintouch", "com.sbi.upi", "com.csam.icici.bank.imobile", "com.snapwork.hdfc",
        "com.axis.mobile", "com.msf.kbank.mobile", "com.bankofbaroda.mconnect", "com.dreamplug.androidapp"
    )

    /** System surfaces where any interaction can change security or install software. */
    private val SYSTEM_SECURITY_PACKAGES = setOf(
        "com.android.settings", "com.google.android.gms", "com.android.vending",
        "com.android.packageinstaller", "com.google.android.packageinstaller", "com.android.permissioncontroller",
        "com.google.android.permissioncontroller"
    )

    /** Apps where a screen action can send something to another person. */
    private val MESSAGING_PACKAGES = setOf(
        "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "com.google.android.apps.messaging",
        "com.android.mms", "com.samsung.android.messaging", "com.google.android.gm", "com.instagram.android",
        "com.facebook.orca", "com.snapchat.android", "com.twitter.android", "com.linkedin.android", "com.discord"
    )

    /**
     * Commerce apps that embed wallets / one-tap checkout. Not private (users need help
     * comparing and preparing carts), but unidentifiable taps and swipe gestures
     * (slide-to-pay) require confirmation, on top of the buy/pay/order verb gate.
     */
    private val COMMERCE_PACKAGES = setOf(
        "in.amazon.mShop.android.shopping", "com.flipkart.android", "com.myntra.android",
        "in.swiggy.android", "com.application.zomato", "com.grofers.customerapp", "com.zeptoconsumerapp",
        "com.bigbasket.mobileapp", "com.ubercab", "com.olacabs.customer", "cris.org.in.prs.ima",
        "com.makemytrip", "com.goibibo", "com.meesho.supply", "com.nykaa.android"
    )

    /** Surfaces that routinely show one-time codes (SMS apps, notification shade). */
    private val CODE_SURFACES = setOf(
        "com.google.android.apps.messaging", "com.android.mms", "com.samsung.android.messaging",
        "com.android.systemui"
    )

    fun isCommerce(pkg: String?): Boolean = pkg != null && pkg in COMMERCE_PACKAGES

    /** On these surfaces every standalone 4–8 digit number is masked regardless of wording. */
    fun isCodeSurface(pkg: String?): Boolean = pkg != null && pkg in CODE_SURFACES

    /** Content of these apps is never captured or sent to any AI provider. */
    fun isPrivate(pkg: String?): Boolean =
        pkg != null && (pkg in PRIVATE_PACKAGES || pkg.contains("bank", true) ||
            pkg.contains(".upi", true) || pkg.contains("wallet", true))

    /** Every interaction (beyond leaving the app) needs explicit confirmation. */
    fun isSensitive(pkg: String?): Boolean = isPrivate(pkg) || (pkg != null && pkg in SYSTEM_SECURITY_PACKAGES)

    fun isMessaging(pkg: String?): Boolean = pkg != null && pkg in MESSAGING_PACKAGES

    private val SECRET_CONTEXT = Regex(
        """(otp|one[- ]?time|passcode|pass code|\bpin\b|cvv|password|verif|security code|\bcode\b|""" +
            """auth|2fa|two[- ]factor|login|log in|sign[- ]?in|token|do not share|don't share)""",
        RegexOption.IGNORE_CASE
    )
    private val SECRET_NUMBER = Regex("""(?<![\d₹$.,])\d{4,8}(?![\d.,])""")
    private val MOSTLY_DIGITS = Regex("""^[\s\d-]{4,}$""")

    /** True when text carries one-time-code / login wording (checked window-wide by perception). */
    fun hasSecretContext(text: String): Boolean = SECRET_CONTEXT.containsMatchIn(text)

    /**
     * Redact one-time codes / PINs from captured text so they never reach memory, logs,
     * or an AI provider. Amounts (₹1,299) are preserved. Bare 4–8 digit numbers are
     * masked when this text — or anything else in the same window ([force]) — carries
     * OTP/PIN/code/login wording, and inputs that are entirely digits are always masked.
     */
    fun redact(text: String, isInputValue: Boolean = false, force: Boolean = false): String {
        if (text.isBlank()) return text
        if (isInputValue && MOSTLY_DIGITS.matches(text)) return "•••• (hidden)"
        if (!force && !SECRET_CONTEXT.containsMatchIn(text)) return text
        return SECRET_NUMBER.replace(text, "••••")
    }
}
