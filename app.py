from flask import Flask, render_template, request, jsonify
import requests
import re
import json
import pdfplumber
import os
import tempfile

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 10 * 1024 * 1024  # 10MB max upload


# ─── Pages ──────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


@app.route("/builder")
def builder():
    return render_template("builder.html")


# ─── Resume Preview ────────────────────────────

@app.route("/api/preview", methods=["POST"])
def preview():
    data = request.get_json()
    template_id = data.get("templateId", "ats_minimal")
    resume = data.get("resumeData", {})

    try:
        html = render_template(f"resumes/{template_id}.html", **resume)
        return html, 200, {"Content-Type": "text/html"}
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/api/templates")
def get_templates():
    templates = [
        {"id": "ats_minimal", "name": "ATS Minimal", "category": "ats"},
        {"id": "ats_professional", "name": "ATS Professional", "category": "ats"},
        {"id": "ats_technical", "name": "ATS Technical", "category": "ats"},
        {"id": "creative_modern", "name": "Modern Creative", "category": "creative"},
        {"id": "creative_elegant", "name": "Elegant Clean", "category": "creative"},
    ]
    return jsonify(templates)


# ─── LinkedIn PDF Upload & Parse ───────────────

@app.route("/api/linkedin/parse-pdf", methods=["POST"])
def parse_linkedin_pdf():
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    file = request.files["file"]

    if file.filename == "":
        return jsonify({"error": "No file selected"}), 400

    if not file.filename.lower().endswith(".pdf"):
        return jsonify({"error": "Please upload a PDF file"}), 400

    try:
        # Save to temp file
        temp_dir = tempfile.mkdtemp()
        temp_path = os.path.join(temp_dir, "linkedin.pdf")
        file.save(temp_path)

        # Extract text from PDF
        full_text = ""
        with pdfplumber.open(temp_path) as pdf:
            for page in pdf.pages:
                page_text = page.extract_text()
                if page_text:
                    full_text += page_text + "\n"

        # Clean up temp file
        os.remove(temp_path)
        os.rmdir(temp_dir)

        if not full_text.strip():
            return jsonify({
                "success": False,
                "error": "Could not extract text from PDF. Make sure it's a LinkedIn profile PDF."
            }), 400

        # Parse the LinkedIn PDF text
        parsed_data = parse_linkedin_text(full_text)

        return jsonify({
            "success": True,
            "message": "LinkedIn PDF parsed successfully!",
            "data": parsed_data,
            "rawTextPreview": full_text[:500]
        })

    except Exception as e:
        return jsonify({
            "success": False,
            "error": f"Failed to parse PDF: {str(e)}"
        }), 500


def parse_linkedin_text(text):
    """Parse LinkedIn PDF text into structured resume data"""

    lines = [line.strip() for line in text.split("\n") if line.strip()]
    result = {
        "firstName": "",
        "lastName": "",
        "headline": "",
        "location": "",
        "summary": "",
        "experience": [],
        "education": [],
        "skills": [],
        "certifications": [],
        "languages": []
    }

    # ─── Extract Name (usually first line) ─────
    if lines:
        name_line = lines[0]
        # LinkedIn PDF usually has "First Last" on the first line
        # Skip if it looks like "LinkedIn" or a URL
        if not name_line.lower().startswith("linkedin") and "http" not in name_line.lower():
            name_parts = name_line.split()
            if len(name_parts) >= 2 and len(name_parts) <= 5:
                result["firstName"] = name_parts[0]
                result["lastName"] = " ".join(name_parts[1:])

    # ─── Find Sections ─────────────────────────
    section_markers = {
        "summary": ["summary", "about"],
        "experience": ["experience"],
        "education": ["education"],
        "skills": ["skills", "top skills"],
        "certifications": ["licenses & certifications", "certifications", "licenses"],
        "languages": ["languages"],
        "honors": ["honors & awards", "honors-awards", "awards"],
        "contact": ["contact"],
    }

    # Identify which lines are section headers
    section_positions = []
    for i, line in enumerate(lines):
        line_lower = line.lower().strip()
        for section_name, markers in section_markers.items():
            for marker in markers:
                if line_lower == marker or line_lower.startswith(marker + " "):
                    section_positions.append((i, section_name))
                    break

    # ─── Extract Headline (usually line 2 or 3) ─
    for i, line in enumerate(lines[1:6], 1):
        line_lower = line.lower()
        # Skip location-like lines, contact info
        if any(marker in line_lower for marker in ["@", "http", "linkedin", "phone", "email"]):
            continue
        # Skip section headers
        if any(line_lower == marker for markers in section_markers.values() for marker in markers):
            continue
        # This is likely the headline
        if len(line) > 5 and len(line) < 200:
            result["headline"] = line
            break

    # ─── Extract Location ──────────────────────
    for line in lines[1:8]:
        # Location patterns: "City, State" or "City, Country"
        if re.match(r'^[A-Z][a-zA-Z\s]+,\s*[A-Z][a-zA-Z\s]+', line):
            if len(line) < 60 and "@" not in line and "http" not in line.lower():
                result["location"] = line
                break

    # ─── Extract sections by position ──────────
    for idx, (pos, section_name) in enumerate(section_positions):
        # Get text until next section
        next_pos = section_positions[idx + 1][0] if idx + 1 < len(section_positions) else len(lines)
        section_lines = lines[pos + 1:next_pos]

        if section_name == "summary":
            result["summary"] = " ".join(section_lines).strip()

        elif section_name == "experience":
            result["experience"] = parse_experience_section(section_lines)

        elif section_name == "education":
            result["education"] = parse_education_section(section_lines)

        elif section_name == "skills":
            result["skills"] = parse_skills_section(section_lines)

        elif section_name == "certifications":
            result["certifications"] = parse_certifications_section(section_lines)

        elif section_name == "languages":
            result["languages"] = [line for line in section_lines if line and len(line) < 50]

    # ─── Fallback: If no sections found, try line-by-line ──
    if not result["experience"] and not result["education"] and not result["skills"]:
        result = fallback_parse(lines, result)

    return result


def parse_experience_section(lines):
    """Parse experience entries from LinkedIn PDF"""
    experiences = []
    current_exp = None

    i = 0
    while i < len(lines):
        line = lines[i]

        # Detect date patterns like "Jan 2020 - Present" or "2020 - 2023"
        date_pattern = r'((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}|(?:\d{4}))\s*[-–—to]+\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}|(?:\d{4})|[Pp]resent)'
        date_match = re.search(date_pattern, line)

        # Duration pattern like "1 yr 3 mos" or "2 years"
        duration_pattern = r'\d+\s*(?:yr|year|mos|month|mo)'

        if date_match:
            # This line has dates, likely part of a job entry
            start_date = date_match.group(1)
            end_date = date_match.group(2)

            if current_exp:
                experiences.append(current_exp)

            # Look back for position and company
            position = ""
            company = ""

            # The position is usually 1-2 lines before the date line
            if i >= 1:
                potential_position = lines[i - 1]
                if not re.search(duration_pattern, potential_position.lower()):
                    position = potential_position

            if i >= 2:
                potential_company = lines[i - 2]
                if not re.search(duration_pattern, potential_company.lower()):
                    company = potential_company

            # Sometimes position and date are on the same line
            date_start_idx = date_match.start()
            if date_start_idx > 0:
                before_date = line[:date_start_idx].strip()
                if before_date:
                    if not position:
                        position = before_date
                    elif not company:
                        company = before_date

            current_exp = {
                "company": clean_text(company),
                "position": clean_text(position),
                "startDate": start_date,
                "endDate": end_date,
                "bullets": []
            }

        elif current_exp:
            # Add as bullet point if it looks like a description
            cleaned = line.strip()
            if (len(cleaned) > 15 and
                not re.search(duration_pattern, cleaned.lower()) and
                not re.match(r'^Page \d+', cleaned)):
                # Remove leading bullet characters
                cleaned = re.sub(r'^[•·\-–—›▸▪]\s*', '', cleaned)
                if cleaned:
                    current_exp["bullets"].append(cleaned)

        i += 1

    if current_exp:
        experiences.append(current_exp)

    return experiences


def parse_education_section(lines):
    """Parse education entries from LinkedIn PDF"""
    education = []
    current_edu = None

    i = 0
    while i < len(lines):
        line = lines[i]

        # Check for degree keywords
        degree_keywords = ["bachelor", "master", "doctor", "phd", "mba", "b.s", "m.s",
                          "b.a", "m.a", "b.tech", "m.tech", "b.e", "m.e", "bsc", "msc",
                          "associate", "diploma", "certificate", "bs", "ms", "ba", "ma"]

        has_degree = any(kw in line.lower() for kw in degree_keywords)

        # Check for year pattern
        year_match = re.search(r'(\d{4})\s*[-–—to]+\s*(\d{4}|[Pp]resent)', line)

        if has_degree:
            if current_edu:
                education.append(current_edu)

            current_edu = {
                "institution": "",
                "degree": clean_text(line),
                "field": "",
                "endDate": ""
            }

            # Previous line might be institution
            if i >= 1 and not any(kw in lines[i-1].lower() for kw in degree_keywords):
                current_edu["institution"] = clean_text(lines[i-1])

        elif year_match and current_edu:
            current_edu["endDate"] = year_match.group(2)

        elif current_edu and not year_match:
            # Could be field of study or institution
            if not current_edu["institution"] and len(line) < 100:
                current_edu["institution"] = clean_text(line)
            elif not current_edu["field"] and len(line) < 100:
                current_edu["field"] = clean_text(line)

        # Sometimes institution is on its own line followed by degree
        if not has_degree and not year_match and i + 1 < len(lines):
            next_line = lines[i + 1]
            if any(kw in next_line.lower() for kw in degree_keywords):
                # This line is likely the institution
                pass  # Will be handled when we process next line

        i += 1

    if current_edu:
        education.append(current_edu)

    # If no structured education found, try simpler approach
    if not education:
        for i, line in enumerate(lines):
            if any(kw in line.lower() for kw in ["university", "college", "institute", "school"]):
                edu_entry = {
                    "institution": clean_text(line),
                    "degree": "",
                    "field": "",
                    "endDate": ""
                }
                # Check next lines for degree and dates
                for j in range(1, min(4, len(lines) - i)):
                    next_line = lines[i + j]
                    year = re.search(r'\d{4}', next_line)
                    if year and not edu_entry["endDate"]:
                        edu_entry["endDate"] = year.group(0)
                    elif not edu_entry["degree"]:
                        edu_entry["degree"] = clean_text(next_line)

                education.append(edu_entry)

    return education


def parse_skills_section(lines):
    """Parse skills from LinkedIn PDF"""
    skills = []
    for line in lines:
        cleaned = line.strip()
        # Skip empty lines, page numbers, endorsement counts
        if (cleaned and
            len(cleaned) < 60 and
            not re.match(r'^\d+$', cleaned) and
            not re.match(r'^Page \d+', cleaned) and
            "endorsement" not in cleaned.lower() and
            cleaned.lower() != "top skills"):
            # Remove leading bullet characters
            cleaned = re.sub(r'^[•·\-–—›▸▪]\s*', '', cleaned)
            if cleaned:
                skills.append(cleaned)
    return skills


def parse_certifications_section(lines):
    """Parse certifications from LinkedIn PDF"""
    certs = []
    current_cert = None

    for line in lines:
        cleaned = line.strip()
        if not cleaned or re.match(r'^Page \d+', cleaned):
            continue

        # Check if this is a date line
        date_match = re.search(r'(?:Issued|Expires)?\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}|\d{4})', cleaned)

        if date_match and current_cert:
            current_cert["date"] = date_match.group(1)
        elif len(cleaned) > 5 and not date_match:
            if current_cert:
                certs.append(current_cert)
            current_cert = {
                "name": cleaned,
                "issuer": "",
                "date": ""
            }

    if current_cert:
        certs.append(current_cert)

    return certs


def fallback_parse(lines, result):
    """Fallback parser when section headers are not found"""

    # Try to find skills by looking for short lines in clusters
    potential_skills = []
    for line in lines:
        if len(line) < 40 and len(line) > 1:
            if not any(c in line for c in ["@", "http", "://", "Page "]):
                if not re.match(r'^\d+$', line):
                    potential_skills.append(line)

    # Try to find experience by looking for date patterns
    for i, line in enumerate(lines):
        date_match = re.search(
            r'((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4})\s*[-–—]\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}|[Pp]resent)',
            line
        )
        if date_match:
            exp = {
                "company": lines[i-2] if i >= 2 else "",
                "position": lines[i-1] if i >= 1 else "",
                "startDate": date_match.group(1),
                "endDate": date_match.group(2),
                "bullets": []
            }
            # Collect bullet points after date
            for j in range(i+1, min(i+8, len(lines))):
                next_line = lines[j]
                if len(next_line) > 20 and not re.search(r'(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}', next_line):
                    bullet = re.sub(r'^[•·\-–—›▸▪]\s*', '', next_line)
                    if bullet:
                        exp["bullets"].append(bullet)
                else:
                    break

            result["experience"].append(exp)

    return result


def clean_text(text):
    """Clean up extracted text"""
    if not text:
        return ""
    # Remove extra whitespace
    text = re.sub(r'\s+', ' ', text).strip()
    # Remove common artifacts
    text = re.sub(r'^[•·\-–—›▸▪]\s*', '', text)
    return text


# ─── GitHub Integration ────────────────────────

@app.route("/api/github/repos", methods=["POST"])
def github_repos():
    data = request.get_json()
    github_url = data.get("githubUrl", "")

    username = extract_github_username(github_url)
    if not username:
        return jsonify({"error": "Invalid GitHub URL"}), 400

    try:
        headers = {
            "Accept": "application/vnd.github.v3+json",
            "User-Agent": "SmartResumeGenerator"
        }

        # Get user profile
        profile_response = requests.get(
            f"https://api.github.com/users/{username}",
            headers=headers, timeout=10
        )

        profile_data = {}
        if profile_response.status_code == 200:
            profile = profile_response.json()
            profile_data = {
                "name": profile.get("name", ""),
                "bio": profile.get("bio", ""),
                "location": profile.get("location", ""),
                "blog": profile.get("blog", ""),
                "publicRepos": profile.get("public_repos", 0),
                "followers": profile.get("followers", 0),
            }

        # Get repos
        repos_response = requests.get(
            f"https://api.github.com/users/{username}/repos",
            headers=headers,
            params={"sort": "updated", "per_page": 10, "type": "owner"},
            timeout=10
        )

        if repos_response.status_code != 200:
            return jsonify({"error": f"GitHub API error: {repos_response.status_code}"}), 400

        repos = repos_response.json()

        projects = []
        for repo in repos:
            if repo.get("fork"):
                continue

            tech_stack = []
            if repo.get("language"):
                tech_stack.append(repo["language"])
            tech_stack.extend(repo.get("topics", [])[:4])

            projects.append({
                "name": repo.get("name", ""),
                "description": repo.get("description", "") or "No description",
                "techStack": list(set(tech_stack)),
                "githubUrl": repo.get("html_url", ""),
                "liveUrl": repo.get("homepage", "") or "",
                "stars": repo.get("stargazers_count", 0),
            })

        return jsonify({
            "success": True,
            "profile": profile_data,
            "projects": projects,
            "username": username
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ─── Validate Deploy Links ─────────────────────

@app.route("/api/validate-link", methods=["POST"])
def validate_link():
    data = request.get_json()
    url = data.get("url", "")

    if not url:
        return jsonify({"valid": False, "error": "No URL"})

    if not url.startswith("http"):
        url = "https://" + url

    try:
        response = requests.head(url, timeout=5, allow_redirects=True)
        is_valid = response.status_code < 400

        platform = "Website"
        if "vercel.app" in url or "vercel.com" in url:
            platform = "Vercel"
        elif "netlify.app" in url or "netlify.com" in url:
            platform = "Netlify"
        elif "onrender.com" in url or "render.com" in url:
            platform = "Render"
        elif "github.io" in url:
            platform = "GitHub Pages"

        return jsonify({"valid": is_valid, "platform": platform, "url": url})
    except:
        return jsonify({"valid": False, "error": "Could not reach URL"})


# ─── Helpers ────────────────────────────────────

def extract_github_username(url):
    if not url:
        return None
    url = url.strip().rstrip("/")
    if "/" not in url and "." not in url:
        return url
    match = re.search(r'github\.com/([a-zA-Z0-9_-]+)', url)
    return match.group(1) if match else None


# ─── Run ────────────────────────────────────────

if __name__ == "__main__":
    app.run(debug=True, port=5000)