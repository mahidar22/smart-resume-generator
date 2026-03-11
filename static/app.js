// ─── State ─────────────────────────────────────

let state = {
    personalInfo: {
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        location: "",
        linkedinUrl: "",
        githubUrl: "",
        portfolioUrl: "",
        renderUrl: "",
        vercelUrl: "",
        netlifyUrl: ""
    },
    summary: "",
    experience: [createExperience()],
    education: [createEducation()],
    technicalSkills: [],
    projects: [createProject()],
    selectedTemplate: "ats_minimal",
    linkedinPdfFile: null
};


function createExperience() {
    return { id: generateId(), company: "", position: "", startDate: "", endDate: "", bullets: [""] };
}

function createEducation() {
    return { id: generateId(), institution: "", degree: "", field: "", endDate: "" };
}

function createProject() {
    return { id: generateId(), name: "", description: "", techStack: [], githubUrl: "", liveUrl: "" };
}

function generateId() {
    return Math.random().toString(36).substring(2, 9);
}


// ═══════════════════════════════════════════════
//  LINKEDIN PDF UPLOAD
// ═══════════════════════════════════════════════

function handleLinkedInPDF(input) {
    const file = input.files[0];
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".pdf")) {
        showNotification("Please select a PDF file", "error");
        input.value = "";
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        showNotification("File too large. Max 10MB.", "error");
        input.value = "";
        return;
    }

    state.linkedinPdfFile = file;
    document.getElementById("linkedin-file-name").textContent = "📄 " + file.name;
    document.getElementById("linkedin-upload-btn").style.display = "inline-block";
}

async function uploadLinkedInPDF() {
    if (!state.linkedinPdfFile) {
        showNotification("Please select a PDF file first", "error");
        return;
    }

    const btn = document.getElementById("linkedin-upload-btn");
    const statusDiv = document.getElementById("linkedin-status");

    btn.disabled = true;
    btn.textContent = "⏳ Parsing PDF...";
    statusDiv.innerHTML = '<p style="color:#666;font-size:13px;">Extracting data from your LinkedIn PDF...</p>';

    try {
        const formData = new FormData();
        formData.append("file", state.linkedinPdfFile);

        const response = await fetch("/api/linkedin/parse-pdf", {
            method: "POST",
            body: formData
        });

        const result = await response.json();

        if (result.success && result.data) {
            const data = result.data;
            let imported = [];

            // ─── Fill Personal Info ───
            if (data.firstName) {
                state.personalInfo.firstName = data.firstName;
                setInputValue("firstName", data.firstName);
                imported.push("Name");
            }
            if (data.lastName) {
                state.personalInfo.lastName = data.lastName;
                setInputValue("lastName", data.lastName);
            }
            if (data.location) {
                state.personalInfo.location = data.location;
                setInputValue("location", data.location);
                imported.push("Location");
            }

            // ─── Fill Summary ───
            if (data.summary) {
                state.summary = data.summary;
                setInputValue("summary", data.summary);
                imported.push("Summary");
            } else if (data.headline) {
                state.summary = data.headline;
                setInputValue("summary", data.headline);
                imported.push("Headline");
            }

            // ─── Fill Experience ───
            if (data.experience && data.experience.length > 0) {
                state.experience = data.experience.map(exp => ({
                    id: generateId(),
                    company: exp.company || "",
                    position: exp.position || "",
                    startDate: exp.startDate || "",
                    endDate: exp.endDate || "",
                    bullets: exp.bullets && exp.bullets.length > 0 ? exp.bullets : [""]
                }));
                renderExperience();
                imported.push(data.experience.length + " Experience entries");
            }

            // ─── Fill Education ───
            if (data.education && data.education.length > 0) {
                state.education = data.education.map(edu => ({
                    id: generateId(),
                    institution: edu.institution || "",
                    degree: edu.degree || "",
                    field: edu.field || "",
                    endDate: edu.endDate || ""
                }));
                renderEducation();
                imported.push(data.education.length + " Education entries");
            }

            // ─── Fill Skills ───
            if (data.skills && data.skills.length > 0) {
                const newSkills = data.skills.filter(s => !state.technicalSkills.includes(s));
                state.technicalSkills = [...state.technicalSkills, ...newSkills];
                renderSkills();
                imported.push(newSkills.length + " Skills");
            }

            // ─── Show Success ───
            statusDiv.innerHTML = `
                <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:14px;margin-top:8px;">
                    <strong style="color:#166534;">✅ LinkedIn PDF Imported Successfully!</strong>
                    <p style="font-size:12px;color:#166534;margin-top:6px;">
                        Imported: ${imported.join(", ")}
                    </p>
                    <p style="font-size:11px;color:#15803d;margin-top:4px;">
                        ⚠️ Please review and edit the imported data below for accuracy.
                    </p>
                </div>
            `;

            showNotification("✅ LinkedIn data imported! Review the details below.", "success");

        } else {
            statusDiv.innerHTML = `
                <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:14px;">
                    <strong style="color:#991b1b;">❌ Could not parse PDF</strong>
                    <p style="font-size:12px;color:#991b1b;margin-top:4px;">
                        ${result.error || "Make sure this is a LinkedIn profile PDF."}
                    </p>
                </div>
            `;
            showNotification("❌ " + (result.error || "Failed to parse PDF"), "error");
        }

    } catch (err) {
        console.error(err);
        statusDiv.innerHTML = `
            <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:14px;">
                <strong style="color:#991b1b;">❌ Upload Failed</strong>
                <p style="font-size:12px;color:#991b1b;margin-top:4px;">
                    Network error. Make sure the server is running.
                </p>
            </div>
        `;
        showNotification("❌ Upload failed. Check your connection.", "error");
    }

    btn.disabled = false;
    btn.textContent = "🔗 Import Data from PDF";
}

function setInputValue(id, value) {
    const el = document.getElementById(id);
    if (el) el.value = value;
}


// ═══════════════════════════════════════════════
//  GITHUB IMPORT
// ═══════════════════════════════════════════════

async function importGitHub() {
    const url = document.getElementById("githubUrl").value.trim();
    if (!url) {
        showNotification("Please enter your GitHub URL first", "error");
        return;
    }

    const btn = document.getElementById("github-import-btn");
    btn.disabled = true;
    btn.textContent = "⏳ Fetching repos...";

    try {
        const response = await fetch("/api/github/repos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ githubUrl: url })
        });

        const result = await response.json();

        if (result.error) {
            showNotification("❌ " + result.error, "error");
            btn.disabled = false;
            btn.textContent = "🐙 Import from GitHub";
            return;
        }

        state.personalInfo.githubUrl = url;

        // Fill profile data if empty
        if (result.profile) {
            if (!state.personalInfo.firstName && result.profile.name) {
                const nameParts = result.profile.name.split(" ");
                state.personalInfo.firstName = nameParts[0] || "";
                state.personalInfo.lastName = nameParts.slice(1).join(" ") || "";
                setInputValue("firstName", state.personalInfo.firstName);
                setInputValue("lastName", state.personalInfo.lastName);
            }
            if (!state.personalInfo.location && result.profile.location) {
                state.personalInfo.location = result.profile.location;
                setInputValue("location", result.profile.location);
            }
            if (!state.summary && result.profile.bio) {
                state.summary = result.profile.bio;
                setInputValue("summary", result.profile.bio);
            }
            if (result.profile.blog && !state.personalInfo.portfolioUrl) {
                state.personalInfo.portfolioUrl = result.profile.blog;
                setInputValue("portfolioUrl", result.profile.blog);
            }
        }

        // Fill projects
        if (result.projects && result.projects.length > 0) {
            state.projects = result.projects.map(proj => ({
                id: generateId(),
                name: proj.name || "",
                description: proj.description || "",
                techStack: proj.techStack || [],
                githubUrl: proj.githubUrl || "",
                liveUrl: proj.liveUrl || ""
            }));
            renderProjects();
        }

        // Extract skills
        const languages = new Set();
        result.projects.forEach(proj => {
            if (proj.techStack) proj.techStack.forEach(t => languages.add(t));
        });
        const newSkills = [...languages].filter(s => s && !state.technicalSkills.includes(s));
        if (newSkills.length > 0) {
            state.technicalSkills = [...state.technicalSkills, ...newSkills];
            renderSkills();
        }

        // Show stats
        const existingStats = document.getElementById("github-stats");
        if (existingStats) existingStats.remove();

        document.getElementById("github-section").insertAdjacentHTML("beforeend", `
            <div id="github-stats" style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px;margin-top:12px;">
                <strong>✅ GitHub Connected</strong> — ${result.projects.length} repos imported, ${newSkills.length} skills detected
                ${result.profile ? `<br><small>👤 ${result.profile.name || result.username} · ${result.profile.publicRepos} repos · ${result.profile.followers} followers</small>` : ""}
            </div>
        `);

        showNotification(`✅ Imported ${result.projects.length} projects from GitHub!`, "success");
    } catch (err) {
        console.error(err);
        showNotification("❌ Failed to fetch GitHub data", "error");
    }

    btn.disabled = false;
    btn.textContent = "🐙 Import from GitHub";
}


// ═══════════════════════════════════════════════
//  VALIDATE DEPLOY LINKS
// ═══════════════════════════════════════════════

async function validateLink(inputId) {
    const input = document.getElementById(inputId);
    const url = input.value.trim();
    if (!url) return;

    const statusEl = document.getElementById(inputId + "-status");
    statusEl.textContent = "Checking...";
    statusEl.style.color = "#666";

    try {
        const response = await fetch("/api/validate-link", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: url })
        });
        const result = await response.json();

        if (result.valid) {
            statusEl.textContent = `✅ ${result.platform} — Live`;
            statusEl.style.color = "#16a34a";
            input.value = result.url;
        } else {
            statusEl.textContent = "❌ Could not reach this URL";
            statusEl.style.color = "#dc2626";
        }
    } catch {
        statusEl.textContent = "⚠️ Could not verify";
        statusEl.style.color = "#d97706";
    }
}


// ═══════════════════════════════════════════════
//  RENDER FUNCTIONS
// ═══════════════════════════════════════════════

function renderExperience() {
    const container = document.getElementById("experience-list");
    if (!container) return;

    container.innerHTML = state.experience.map((exp, i) => `
        <div class="entry-card" data-id="${exp.id}">
            <div class="entry-header">
                <span>Experience #${i + 1}</span>
                ${state.experience.length > 1 ?
                    `<button class="btn btn-danger" onclick="removeExperience('${exp.id}')">Remove</button>` : ""}
            </div>
            <div class="form-grid">
                <div class="form-group">
                    <label>Company</label>
                    <input type="text" placeholder="Google" value="${escapeHtml(exp.company)}"
                        onchange="updateExperience('${exp.id}', 'company', this.value)">
                </div>
                <div class="form-group">
                    <label>Position</label>
                    <input type="text" placeholder="Software Engineer" value="${escapeHtml(exp.position)}"
                        onchange="updateExperience('${exp.id}', 'position', this.value)">
                </div>
                <div class="form-group">
                    <label>Start Date</label>
                    <input type="text" placeholder="Jan 2022" value="${escapeHtml(exp.startDate)}"
                        onchange="updateExperience('${exp.id}', 'startDate', this.value)">
                </div>
                <div class="form-group">
                    <label>End Date</label>
                    <input type="text" placeholder="Present" value="${escapeHtml(exp.endDate)}"
                        onchange="updateExperience('${exp.id}', 'endDate', this.value)">
                </div>
            </div>
            <label style="font-size:13px;font-weight:600;color:#374151;margin-top:12px;display:block;">Achievements</label>
            <div id="bullets-${exp.id}">
                ${exp.bullets.map((b, bi) => `
                    <div class="bullet-row">
                        <span>•</span>
                        <input type="text" placeholder="Led a team of 5 engineers..."
                            value="${escapeHtml(b)}"
                            onchange="updateBullet('${exp.id}', ${bi}, this.value)">
                        ${exp.bullets.length > 1 ?
                            `<button class="btn btn-danger btn-sm" onclick="removeBullet('${exp.id}', ${bi})">×</button>` : ""}
                    </div>
                `).join("")}
            </div>
            <button class="add-btn" onclick="addBullet('${exp.id}')">+ Add bullet</button>
        </div>
    `).join("");
}

function renderEducation() {
    const container = document.getElementById("education-list");
    if (!container) return;

    container.innerHTML = state.education.map((edu, i) => `
        <div class="entry-card" data-id="${edu.id}">
            <div class="entry-header">
                <span>Education #${i + 1}</span>
                ${state.education.length > 1 ?
                    `<button class="btn btn-danger" onclick="removeEducation('${edu.id}')">Remove</button>` : ""}
            </div>
            <div class="form-grid">
                <div class="form-group">
                    <label>Institution</label>
                    <input type="text" placeholder="MIT" value="${escapeHtml(edu.institution)}"
                        onchange="updateEducation('${edu.id}', 'institution', this.value)">
                </div>
                <div class="form-group">
                    <label>Degree</label>
                    <input type="text" placeholder="B.S." value="${escapeHtml(edu.degree)}"
                        onchange="updateEducation('${edu.id}', 'degree', this.value)">
                </div>
                <div class="form-group">
                    <label>Field</label>
                    <input type="text" placeholder="Computer Science" value="${escapeHtml(edu.field)}"
                        onchange="updateEducation('${edu.id}', 'field', this.value)">
                </div>
                <div class="form-group">
                    <label>End Date</label>
                    <input type="text" placeholder="2024" value="${escapeHtml(edu.endDate)}"
                        onchange="updateEducation('${edu.id}', 'endDate', this.value)">
                </div>
            </div>
        </div>
    `).join("");
}

function renderSkills() {
    const container = document.getElementById("skills-tags");
    if (!container) return;

    container.innerHTML = state.technicalSkills.map(skill => `
        <span class="skill-tag">
            ${escapeHtml(skill)}
            <button onclick="removeSkill('${escapeHtml(skill)}')">&times;</button>
        </span>
    `).join("");
}

function renderProjects() {
    const container = document.getElementById("projects-list");
    if (!container) return;

    container.innerHTML = state.projects.map((proj, i) => `
        <div class="entry-card" data-id="${proj.id}">
            <div class="entry-header">
                <span>Project #${i + 1}</span>
                ${state.projects.length > 1 ?
                    `<button class="btn btn-danger" onclick="removeProject('${proj.id}')">Remove</button>` : ""}
            </div>
            <div class="form-grid">
                <div class="form-group full-width">
                    <label>Project Name</label>
                    <input type="text" placeholder="My Awesome Project" value="${escapeHtml(proj.name)}"
                        onchange="updateProject('${proj.id}', 'name', this.value)">
                </div>
                <div class="form-group full-width">
                    <label>Description</label>
                    <textarea placeholder="A brief description..." rows="2"
                        onchange="updateProject('${proj.id}', 'description', this.value)">${escapeHtml(proj.description)}</textarea>
                </div>
                <div class="form-group full-width">
                    <label>Tech Stack (comma separated)</label>
                    <input type="text" placeholder="React, Python, PostgreSQL"
                        value="${proj.techStack.map(escapeHtml).join(', ')}"
                        onchange="updateProject('${proj.id}', 'techStack', this.value.split(',').map(s=>s.trim()).filter(Boolean))">
                </div>
                <div class="form-group">
                    <label>GitHub URL</label>
                    <input type="url" placeholder="https://github.com/user/repo"
                        value="${escapeHtml(proj.githubUrl || '')}"
                        onchange="updateProject('${proj.id}', 'githubUrl', this.value)">
                </div>
                <div class="form-group">
                    <label>Live Demo URL</label>
                    <input type="url" placeholder="https://myapp.vercel.app"
                        value="${escapeHtml(proj.liveUrl || '')}"
                        onchange="updateProject('${proj.id}', 'liveUrl', this.value)">
                </div>
            </div>
        </div>
    `).join("");
}

function renderTemplates() {
    document.querySelectorAll(".template-card").forEach(card => {
        card.classList.toggle("selected", card.dataset.id === state.selectedTemplate);
    });
}

function escapeHtml(text) {
    if (!text) return "";
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}


// ═══════════════════════════════════════════════
//  UPDATE FUNCTIONS
// ═══════════════════════════════════════════════

function updatePersonalInfo(field, value) { state.personalInfo[field] = value; }
function updateSummary(value) { state.summary = value; }

function updateExperience(id, field, value) {
    const exp = state.experience.find(e => e.id === id);
    if (exp) exp[field] = value;
}
function addExperience() { state.experience.push(createExperience()); renderExperience(); }
function removeExperience(id) { state.experience = state.experience.filter(e => e.id !== id); renderExperience(); }

function updateBullet(expId, index, value) {
    const exp = state.experience.find(e => e.id === expId);
    if (exp) exp.bullets[index] = value;
}
function addBullet(expId) {
    const exp = state.experience.find(e => e.id === expId);
    if (exp) { exp.bullets.push(""); renderExperience(); }
}
function removeBullet(expId, index) {
    const exp = state.experience.find(e => e.id === expId);
    if (exp) { exp.bullets.splice(index, 1); renderExperience(); }
}

function updateEducation(id, field, value) {
    const edu = state.education.find(e => e.id === id);
    if (edu) edu[field] = value;
}
function addEducation() { state.education.push(createEducation()); renderEducation(); }
function removeEducation(id) { state.education = state.education.filter(e => e.id !== id); renderEducation(); }

function addSkill() {
    const input = document.getElementById("skill-input");
    const value = input.value.trim();
    if (value && !state.technicalSkills.includes(value)) {
        state.technicalSkills.push(value);
        input.value = "";
        renderSkills();
    }
}
function removeSkill(skill) {
    state.technicalSkills = state.technicalSkills.filter(s => s !== skill);
    renderSkills();
}
function handleSkillKeydown(event) {
    if (event.key === "Enter") { event.preventDefault(); addSkill(); }
}

function updateProject(id, field, value) {
    const proj = state.projects.find(p => p.id === id);
    if (proj) proj[field] = value;
}
function addProject() { state.projects.push(createProject()); renderProjects(); }
function removeProject(id) { state.projects = state.projects.filter(p => p.id !== id); renderProjects(); }

function selectTemplate(id) { state.selectedTemplate = id; renderTemplates(); }


// ═══════════════════════════════════════════════
//  NOTIFICATION
// ═══════════════════════════════════════════════

function showNotification(message, type) {
    const existing = document.getElementById("notification");
    if (existing) existing.remove();

    const colors = {
        success: { bg: "#f0fdf4", border: "#bbf7d0", text: "#166534" },
        error: { bg: "#fef2f2", border: "#fecaca", text: "#991b1b" },
        warning: { bg: "#fffbeb", border: "#fde68a", text: "#92400e" }
    };
    const c = colors[type] || colors.warning;

    const div = document.createElement("div");
    div.id = "notification";
    div.style.cssText = `
        position:fixed;top:80px;right:20px;z-index:9999;
        background:${c.bg};border:1px solid ${c.border};color:${c.text};
        padding:14px 20px;border-radius:10px;font-size:14px;
        max-width:420px;box-shadow:0 4px 12px rgba(0,0,0,0.1);
        animation:slideIn 0.3s ease;
    `;
    div.innerHTML = `${message} <button onclick="this.parentElement.remove()" style="background:none;border:none;font-size:18px;cursor:pointer;margin-left:8px;color:${c.text};">&times;</button>`;
    document.body.appendChild(div);
    setTimeout(() => { if (div.parentElement) div.remove(); }, 6000);
}


// ═══════════════════════════════════════════════
//  COLLECT DATA & PREVIEW & DOWNLOAD
// ═══════════════════════════════════════════════

function collectPersonalInfo() {
    ["firstName","lastName","email","phone","location","linkedinUrl",
     "githubUrl","portfolioUrl","renderUrl","vercelUrl","netlifyUrl"].forEach(field => {
        const el = document.getElementById(field);
        if (el) state.personalInfo[field] = el.value;
    });
    const summaryEl = document.getElementById("summary");
    if (summaryEl) state.summary = summaryEl.value;
}

function getResumeData() {
    collectPersonalInfo();

    const links = [];
    if (state.personalInfo.linkedinUrl) links.push({ label: "LinkedIn", url: state.personalInfo.linkedinUrl });
    if (state.personalInfo.githubUrl) links.push({ label: "GitHub", url: state.personalInfo.githubUrl });
    if (state.personalInfo.portfolioUrl) links.push({ label: "Portfolio", url: state.personalInfo.portfolioUrl });
    if (state.personalInfo.renderUrl) links.push({ label: "Render", url: state.personalInfo.renderUrl });
    if (state.personalInfo.vercelUrl) links.push({ label: "Vercel", url: state.personalInfo.vercelUrl });
    if (state.personalInfo.netlifyUrl) links.push({ label: "Netlify", url: state.personalInfo.netlifyUrl });

    return {
        personalInfo: state.personalInfo,
        summary: state.summary,
        experience: state.experience.filter(e => e.company || e.position),
        education: state.education.filter(e => e.institution || e.degree),
        technicalSkills: state.technicalSkills.filter(Boolean),
        projects: state.projects.filter(p => p.name),
        links: links
    };
}

async function showPreview() {
    const resumeData = getResumeData();
    if (!resumeData.personalInfo.firstName || !resumeData.personalInfo.lastName) {
        showNotification("Please fill in First Name and Last Name", "error");
        return;
    }

    const modal = document.getElementById("preview-modal");
    const iframe = document.getElementById("preview-iframe");
    const loading = document.getElementById("preview-loading");

    modal.classList.add("active");
    iframe.style.display = "none";
    loading.style.display = "block";
    loading.textContent = "Loading preview...";

    try {
        const response = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templateId: state.selectedTemplate, resumeData })
        });
        const html = await response.text();
        iframe.srcdoc = html;
        iframe.onload = () => { loading.style.display = "none"; iframe.style.display = "block"; };
    } catch (err) {
        loading.textContent = "Failed to load preview";
    }
}

function closePreview() {
    document.getElementById("preview-modal").classList.remove("active");
}

async function downloadPDF() {
    const resumeData = getResumeData();
    if (!resumeData.personalInfo.firstName || !resumeData.personalInfo.lastName) {
        showNotification("Please fill in First Name and Last Name", "error");
        return;
    }

    const btn = document.getElementById("download-btn");
    btn.disabled = true;
    btn.textContent = "⏳ Generating...";

    try {
        const response = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templateId: state.selectedTemplate, resumeData })
        });
        const html = await response.text();

        const printWindow = window.open("", "_blank");
        printWindow.document.write(html);
        printWindow.document.close();
        printWindow.onload = () => { printWindow.print(); };
        setTimeout(() => { try { printWindow.print(); } catch(e) {} }, 1000);

        showNotification("✅ Print dialog opened! Select 'Save as PDF'", "success");
    } catch (err) {
        showNotification("❌ Failed to generate. Try again.", "error");
    }

    btn.disabled = false;
    btn.textContent = "📥 Download PDF";
}


// ═══════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════

const styleSheet = document.createElement("style");
styleSheet.textContent = `@keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }`;
document.head.appendChild(styleSheet);

document.addEventListener("DOMContentLoaded", () => {
    renderExperience();
    renderEducation();
    renderSkills();
    renderProjects();
    renderTemplates();
});