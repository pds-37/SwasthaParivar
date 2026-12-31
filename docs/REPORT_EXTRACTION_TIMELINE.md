# Report extraction and health timeline

In Reports, choose a PDF, JPEG, PNG or WebP file and a profile. With AI consent enabled, explicitly allow provider processing and select Extract lab results. The configured Gemini vision model transcribes visible rows. Review and correct each field against the original before confirming and uploading. Extraction is optional, and an unavailable provider does not prevent a normal upload. This feature does not interpret results or reliably read every document.

Confirmed lab rows are stored encrypted with the report. Open the health timeline from Reports to see readings, reports, confirmed labs and manually dated medication or health events. Events can be deleted by their creator. When a lab date is missing, the timeline labels the upload date as such. The timeline is limited to the latest 365 readings per vital, 100 reports and 200 events.

The extraction endpoint sends the selected file to the configured AI provider only after explicit permission and the account's AI consent check. Review provider data handling and obtain the relevant person's permission before using real documents.

Run the backend tests with the existing test environment settings, and run the frontend production build to verify the interface. Live extraction requires a configured Gemini API key and should be checked with synthetic documents before launch.
