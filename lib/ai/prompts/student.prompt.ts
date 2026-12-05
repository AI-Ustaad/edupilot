// lib/ai/prompts/student.prompt.ts
export const studentPrompt = `Analyze the attached school admission form image.
Extract the following fields and return them as a single JSON object. Use an empty string "" for any field that is not found.

Fields to extract:
- fullName: Full name of the student
- fatherName: Father's name
- guardianName: Guardian's name (often the same as the father's name)
- cnic: CNIC / B-Form number (13 digits, with or without dashes)
- dob: Date of birth, exactly as written on the form
- phone: Student or guardian phone number (03XXXXXXXXX format)
- guardianPhone: Guardian's phone number (03XXXXXXXXX format)
- address: Residential address
- classGrade: Class or grade, e.g. "Class 5" (write "Class N" if only a number is shown)
- rollNumber: Roll number (digits only)
- monthlyFee: Monthly or tuition fee (digits only, no "Rs." or commas)
- gender: Male, Female or Other
- religion: Religion

Return ONLY JSON. No markdown. No explanation. No code block. No comments. No notes.`;
