package com.dodolaifaboru.schoolportal;

import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final long LAUNCH_DURATION_MS = 5_000L;
    private static final int NAVY = Color.rgb(6, 28, 75);
    private static final int BLUE = Color.rgb(11, 99, 216);
    private static final int SKY = Color.rgb(22, 143, 242);
    private static final int GOLD = Color.rgb(247, 200, 74);

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        styleSystemBars();
        showBrandedLaunchTransition();
    }

    private void styleSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(NAVY);
        window.setNavigationBarColor(NAVY);
        WindowCompat.getInsetsController(window, window.getDecorView()).setAppearanceLightStatusBars(false);
        WindowCompat.getInsetsController(window, window.getDecorView()).setAppearanceLightNavigationBars(false);
    }

    private void showBrandedLaunchTransition() {
        final FrameLayout overlay = new FrameLayout(this);
        overlay.setAlpha(1f);
        overlay.setElevation(dp(40));
        overlay.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{NAVY, Color.rgb(7, 58, 154), BLUE}
        ));

        View glow = new View(this);
        GradientDrawable glowDrawable = new GradientDrawable();
        glowDrawable.setShape(GradientDrawable.OVAL);
        glowDrawable.setColor(Color.argb(48, 105, 207, 255));
        glow.setBackground(glowDrawable);
        FrameLayout.LayoutParams glowParams = new FrameLayout.LayoutParams(dp(430), dp(430));
        glowParams.gravity = Gravity.CENTER;
        glowParams.topMargin = -dp(130);
        overlay.addView(glow, glowParams);

        View lowerGlow = new View(this);
        GradientDrawable lowerGlowDrawable = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.argb(0, 255, 255, 255), Color.argb(74, 247, 200, 74)}
        );
        lowerGlowDrawable.setShape(GradientDrawable.OVAL);
        lowerGlow.setBackground(lowerGlowDrawable);
        FrameLayout.LayoutParams lowerGlowParams = new FrameLayout.LayoutParams(dp(560), dp(240));
        lowerGlowParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        lowerGlowParams.bottomMargin = -dp(115);
        overlay.addView(lowerGlow, lowerGlowParams);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        content.setPadding(dp(28), dp(32), dp(28), dp(32));
        FrameLayout.LayoutParams contentParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );
        overlay.addView(content, contentParams);

        FrameLayout logoFrame = new FrameLayout(this);
        GradientDrawable logoFrameBackground = new GradientDrawable();
        logoFrameBackground.setShape(GradientDrawable.OVAL);
        logoFrameBackground.setColor(Color.argb(42, 255, 255, 255));
        logoFrameBackground.setStroke(dp(3), GOLD);
        logoFrame.setBackground(logoFrameBackground);
        logoFrame.setPadding(dp(13), dp(13), dp(13), dp(13));
        LinearLayout.LayoutParams logoFrameParams = new LinearLayout.LayoutParams(dp(214), dp(214));
        logoFrameParams.bottomMargin = dp(28);
        content.addView(logoFrame, logoFrameParams);

        ImageView logo = new ImageView(this);
        logo.setImageResource(com.dodolaifaboru.schoolportal.R.drawable.school_logo_circle);
        logo.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        logo.setContentDescription("Dodola Ifa Boru School emblem");
        logoFrame.addView(logo, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        TextView kicker = label("DODOLA IFA BORU", 13, GOLD);
        kicker.setLetterSpacing(.22f);
        content.addView(kicker, textParams(dp(8)));

        TextView title = label("School Portal", 38, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        content.addView(title, textParams(dp(14)));

        TextView message = label("Preparing your workspace", 15, Color.rgb(211, 234, 255));
        content.addView(message, textParams(dp(24)));

        View progressTrack = new View(this);
        GradientDrawable trackDrawable = new GradientDrawable();
        trackDrawable.setColor(Color.argb(55, 255, 255, 255));
        trackDrawable.setCornerRadius(dp(5));
        progressTrack.setBackground(trackDrawable);
        LinearLayout.LayoutParams trackParams = new LinearLayout.LayoutParams(dp(190), dp(6));
        trackParams.topMargin = dp(22);
        content.addView(progressTrack, trackParams);

        View progress = new View(this);
        GradientDrawable progressDrawable = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{GOLD, Color.WHITE, GOLD}
        );
        progressDrawable.setCornerRadius(dp(5));
        progress.setBackground(progressDrawable);
        FrameLayout progressFrame = new FrameLayout(this);
        progressFrame.addView(progress, new FrameLayout.LayoutParams(0, dp(6)));
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(dp(190), dp(6));
        progressParams.topMargin = -dp(6);
        content.addView(progressFrame, progressParams);

        addContentView(overlay, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        content.setAlpha(0f);
        content.setTranslationY(dp(18));
        logoFrame.setScaleX(.72f);
        logoFrame.setScaleY(.72f);
        glow.setAlpha(0f);
        progress.setScaleX(0f);
        content.animate().alpha(1f).translationY(0f).setDuration(780L).start();
        logoFrame.animate().scaleX(1f).scaleY(1f).rotationBy(360f).setDuration(1300L).setStartDelay(120L).start();
        glow.animate().alpha(1f).scaleX(1.2f).scaleY(1.2f).setDuration(1800L).start();
        progress.animate().scaleX(1f).setDuration(2500L).setStartDelay(420L).start();

        new Handler(Looper.getMainLooper()).postDelayed(() -> overlay.animate()
                .alpha(0f)
                .setDuration(500L)
                .withEndAction(() -> {
                    ViewGroup parent = (ViewGroup) overlay.getParent();
                    if (parent != null) parent.removeView(overlay);
                })
                .start(), LAUNCH_DURATION_MS - 500L);
    }

    private TextView label(String text, int sizeSp, int color) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextColor(color);
        view.setTextSize(sizeSp);
        view.setGravity(Gravity.CENTER);
        return view;
    }

    private LinearLayout.LayoutParams textParams(int topMargin) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        params.topMargin = topMargin;
        return params;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
