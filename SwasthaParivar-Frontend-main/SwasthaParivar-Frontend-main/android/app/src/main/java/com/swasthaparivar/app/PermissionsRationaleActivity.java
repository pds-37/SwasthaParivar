package com.swasthaparivar.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.appcompat.app.AlertDialog;

public class PermissionsRationaleActivity extends Activity {
    private static final String PRIVACY_URL = "https://swastha-parivar-ten.vercel.app/privacy";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        new AlertDialog.Builder(this)
            .setTitle("Health Connect data use")
            .setMessage(
                "Swastha Parivar reads only the steps, heart rate, sleep, and weight data you allow. " +
                "It imports up to 30 days into the family member you selected, to show health records " +
                "and features you choose. Data is not written back to Health Connect or used for ads. " +
                "Disconnect in Health records to stop future imports. Previously imported data stays " +
                "in your Swastha Parivar account until you delete it."
            )
            .setPositiveButton("Read privacy policy", (dialog, which) -> {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_URL)));
                finish();
            })
            .setNegativeButton("Close", (dialog, which) -> finish())
            .setOnCancelListener(dialog -> finish())
            .show();
    }
}
