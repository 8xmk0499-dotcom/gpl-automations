export function friendlyErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (/No URLs found/i.test(message)) {
    return 'No URLs were found. Add at least one valid URL in Target URLs.';
  }

  const skippedStatusMatch = message.match(/Skipped protected page HTTP ([^\s]+)/i);
  if (skippedStatusMatch) {
    if (skippedStatusMatch[1] === '200') {
      return 'Skipped because the website returned HTTP 200, but the page content showed blocked, access denied, or password protected text.';
    }
    return `Skipped because the page was blocked, access denied, or password protected. HTTP status: ${skippedStatusMatch[1]}.`;
  }

  const pageStatusMatch = message.match(/Page returned HTTP (\d+)/i);
  if (pageStatusMatch) {
    return `The page did not open properly. Website returned HTTP ${pageStatusMatch[1]}, so the form could not be tested.`;
  }

  if (/page\.goto: Timeout|navigating to .* waiting until/i.test(message)) {
    return 'The page was too slow or stuck while opening, so the script could not reach the form check for this URL.';
  }

  const leadApiStatusMatch = message.match(/Lead API returned HTTP ([^:]+):\s*([\s\S]*)/i);
  if (leadApiStatusMatch) {
    const status = leadApiStatusMatch[1];
    const responseText = leadApiStatusMatch[2].trim();
    if (status === '429') {
      return `Lead API rejected the submission because too many requests were sent. HTTP 429${
        responseText ? `: ${responseText}` : '.'
      }`;
    }
    return `Lead API did not accept the submission. HTTP ${status}${
      responseText ? `: ${responseText}` : '.'
    }`;
  }

  if (/No lead form entry point found|No visible form|No usable lead form/i.test(message)) {
    return 'No usable lead form was found on this page.';
  }

  if (/Element is not visible|locator\.click/i.test(message)) {
    return 'The script found a submit button, but it was hidden or not clickable.';
  }

  if (/Required fields should be mapped|unmatchedRequiredFields/i.test(message)) {
    return 'One or more required form fields could not be identified in the field map.';
  }

  if (/no enquiry API call detected/i.test(message)) {
    return 'The form was submitted, but no lead/enquiry API request was captured.';
  }

  if (/No lead API was captured, and no thank-you URL ID was found/i.test(message)) {
    return 'No lead API was captured, and the thank-you page did not provide a lead ID.';
  }

  if (/Required formData fields should be present/i.test(message)) {
    return 'Some required submitted values were missing from the API formData.';
  }

  if (/Submitted values should match formData values/i.test(message)) {
    return 'Some values submitted in API formData did not match the values entered in the form.';
  }

  if (/Submit button should not trigger multiple enquiry API requests/i.test(message)) {
    return 'A quick second click sent the enquiry API more than once. The submit button may not be blocking repeat clicks.';
  }

  if (/Thank-you URL should contain/i.test(message)) {
    return 'The thank-you page opened, but its URL did not contain a lead/enquiry ID.';
  }

  if (/Thank-you URL id should match/i.test(message)) {
    return 'The thank-you page ID did not match the API response lead ID.';
  }

  if (/Captcha field was found/i.test(message)) {
    return 'A captcha field was found, but the script could not calculate its value.';
  }

  return message || 'The test failed for this URL.';
}
