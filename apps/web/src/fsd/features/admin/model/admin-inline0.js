// Behavior migrated from admin-inline0; resources are owned by the React mount.

export default function initialize(scope, context) {
  const tbody = scope.document.getElementById("usersTable");
  const replyModal = scope.document.getElementById("replyModal");
  let usersPage = 1;
  const usersLimit = 10;
  let txPage = 1;
  const txLimit = 10;
  let ticketsPage = 1;
  const ticketsLimit = 10;
  async function loadAdminProfile() {
    try {
      const res = await scope.fetch(`${context.API_BASE_URL}/profile`, {
        headers: {
          Authorization: `Bearer ${context.token}`,
        },
      });
      if (res.ok) {
        const user = await res.json();
        const navAvatar = scope.document.getElementById("navAvatar");
        const navUsername = scope.document.getElementById("navUsername");
        const menuName = scope.document.getElementById("menuName");
        const menuEmail = scope.document.getElementById("menuEmail");
        const dropdownAvatar = scope.document.querySelector(".dropdown-avatar");
        if (user.avatar) {
          navAvatar.src = user.avatar;
          dropdownAvatar.src = user.avatar;
        }
        if (user.name) {
          navUsername.textContent = user.name;
          menuName.textContent = user.name;
        }
        if (user.email) menuEmail.textContent = user.email;
      }
    } catch (e) {
      console.error("Profile load error", e);
    }
  }
  function setPaginationLoading(type, isLoading) {
    const prevBtn = scope.document.getElementById(`prev${type}Btn`);
    const nextBtn = scope.document.getElementById(`next${type}Btn`);
    if (isLoading) {
      if (prevBtn) prevBtn.disabled = true;
      if (nextBtn) nextBtn.disabled = true;
    }
  }
  function updatePaginationUI(type, meta) {
    const prevBtn = scope.document.getElementById(`prev${type}Btn`);
    const nextBtn = scope.document.getElementById(`next${type}Btn`);
    const infoSpan = scope.document.getElementById(
      `${type.toLowerCase()}PageInfo`,
    );
    if (infoSpan) {
      infoSpan.textContent = `Page ${meta.page} of ${meta.lastPage} (Total: ${meta.total})`;
    }
    if (prevBtn) {
      prevBtn.disabled = meta.page <= 1;
      const newPrev = prevBtn.cloneNode(true);
      prevBtn.parentNode.replaceChild(newPrev, prevBtn);
      scope.listen(newPrev, "click", () => {
        if (type === "User") {
          usersPage--;
          loadUsers();
        }
        if (type === "Tx") {
          txPage--;
          loadTransactions();
        }
        if (type === "Ticket") {
          ticketsPage--;
          loadAdminTickets();
        }
      });
    }
    if (nextBtn) {
      nextBtn.disabled = meta.page >= meta.lastPage;
      const newNext = nextBtn.cloneNode(true);
      nextBtn.parentNode.replaceChild(newNext, nextBtn);
      scope.listen(newNext, "click", () => {
        if (type === "User") {
          usersPage++;
          loadUsers();
        }
        if (type === "Tx") {
          txPage++;
          loadTransactions();
        }
        if (type === "Ticket") {
          ticketsPage++;
          loadAdminTickets();
        }
      });
    }
  }
  async function loadUsers() {
    setPaginationLoading("User", true);
    const refreshIcon = scope.document.getElementById("refreshIconUsers");
    if (refreshIcon) refreshIcon.classList.add("spin");
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/are-you-sure-you-want-to-admin/users?page=${usersPage}&limit=${usersLimit}`,
        {
          headers: {
            Authorization: `Bearer ${context.token}`,
          },
        },
      );
      if (res.status === 403 || res.status === 401) {
        alert("Session expired or access denied.");
        localStorage.removeItem("authToken");
        scope.window.location.href = "index.html";
        return;
      }
      const result = await res.json();
      const users = result.data ? result.data : result;
      const meta = result.meta || {
        page: 1,
        lastPage: 1,
        total: users.length,
      };
      tbody.replaceChildren();
      if (users.length === 0) {
        const tr = scope.document.createElement("tr");
        const td = scope.document.createElement("td");
        td.colSpan = 6;
        td.style.textAlign = "center";
        td.textContent = "No users found";
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else {
        users.forEach((u) => {
          const tr = scope.document.createElement("tr");

          const tdId = scope.document.createElement("td");
          tdId.setAttribute("data-label", "ID");
          tdId.textContent = `#${u.id ?? ""}`;

          const tdEmail = scope.document.createElement("td");
          tdEmail.setAttribute("data-label", "Email");
          tdEmail.title = String(u.email ?? "");
          tdEmail.textContent = String(u.email ?? "");

          const tdName = scope.document.createElement("td");
          tdName.setAttribute("data-label", "Name");
          tdName.textContent = u.name ? String(u.name) : "-";

          const tdRole = scope.document.createElement("td");
          tdRole.setAttribute("data-label", "Role");
          if (u.role === "admin") {
            const badge = scope.document.createElement("span");
            badge.className = "badge badge-admin";
            badge.textContent = "ADMIN";
            tdRole.appendChild(badge);
          } else {
            tdRole.textContent = "User";
          }

          const tdCredits = scope.document.createElement("td");
          tdCredits.setAttribute("data-label", "Credits");
          const strong = scope.document.createElement("strong");
          strong.textContent = u.credits ? String(u.credits) : "0.00";
          tdCredits.appendChild(strong);

          const tdAction = scope.document.createElement("td");
          tdAction.setAttribute("data-label", "Action");
          tdAction.style.textAlign = "right";
          const btn = scope.document.createElement("button");
          btn.className = "action-btn";
          btn.setAttribute("aria-label", "Add Credits");
          btn.textContent = "+ Credits";
          scope.listen(btn, "click", () => addCreditsPrompt(u.id));
          tdAction.appendChild(btn);

          tr.append(tdId, tdEmail, tdName, tdRole, tdCredits, tdAction);
          tbody.appendChild(tr);
        });
      }
      updatePaginationUI("User", meta);
    } catch (e) {
      console.error(e);
    } finally {
      if (refreshIcon) refreshIcon.classList.remove("spin");
    }
  }
  async function loadTransactions() {
    setPaginationLoading("Tx", true);
    const refreshIcon = scope.document.getElementById("refreshIconUsers");
    if (refreshIcon) refreshIcon.classList.add("spin");
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/are-you-sure-you-want-to-admin/transactions`,
        {
          headers: {
            Authorization: `Bearer ${context.token}`,
          },
        },
      );
      if (res.status === 403 || res.status === 401) {
        alert("Session expired or access denied.");
        localStorage.removeItem("authToken");
        scope.window.location.href = "index.html";
        return;
      }
      const result = await res.json();
      const transactions = result.data;
      const meta = result.meta || {
        page: 1,
        lastPage: 1,
        total: transactions.length,
      };
      const purchaseBody = scope.document.getElementById("transactionsTable");
      const usageBody = scope.document.getElementById("usageTableBody");
      purchaseBody.replaceChildren();
      usageBody.replaceChildren();
      transactions.forEach((tx) => {
        const date = new Date(tx.createdAt).toLocaleString();
        const userEmail = tx.user?.email || "N/A";
        const tr = scope.document.createElement("tr");
        if (tx.type === "PURCHASE" || !tx.type) {
          let statusClass = "status-pending";
          if (tx.status === "APPROVED") statusClass = "status-approved";
          if (tx.status === "DECLINED") statusClass = "status-declined";

          const tdId = scope.document.createElement("td");
          tdId.textContent = String(tx.id ?? "");
          const tdEmail = scope.document.createElement("td");
          tdEmail.style.wordBreak = "break-all";
          tdEmail.textContent = String(userEmail);
          const tdAmount = scope.document.createElement("td");
          tdAmount.textContent = `$${tx.amount ?? ""}`;
          const tdCredits = scope.document.createElement("td");
          tdCredits.style.color = "#1dd1a1";
          tdCredits.textContent = `+${tx.creditsAmount ?? ""}`;
          const tdProvider = scope.document.createElement("td");
          tdProvider.textContent = String(tx.provider ?? "");
          const tdStatus = scope.document.createElement("td");
          const statusSpan = scope.document.createElement("span");
          statusSpan.className = statusClass;
          statusSpan.textContent = String(tx.status ?? "");
          tdStatus.appendChild(statusSpan);
          const tdDate = scope.document.createElement("td");
          tdDate.textContent = date;

          tr.append(tdId, tdEmail, tdAmount, tdCredits, tdProvider, tdStatus, tdDate);
          purchaseBody.appendChild(tr);
        } else {
          const isRefund = tx.type === "REFUND";
          const statusClass = isRefund ? "status-refund" : "status-spent";

          const tdId = scope.document.createElement("td");
          tdId.textContent = String(tx.id ?? "");
          const tdEmail = scope.document.createElement("td");
          tdEmail.style.wordBreak = "break-all";
          tdEmail.textContent = String(userEmail);
          const tdModel = scope.document.createElement("td");
          if (tx.model) {
            const code = scope.document.createElement("code");
            code.style.color = "#1dd1a1";
            code.textContent = String(tx.model);
            tdModel.appendChild(code);
          } else {
            tdModel.textContent = String(tx.description || "AI Request");
          }
          const tdCredits = scope.document.createElement("td");
          tdCredits.style.fontWeight = "bold";
          tdCredits.style.color = tx.creditsAmount > 0 ? "#1dd1a1" : "#ee5253";
          tdCredits.textContent = `${tx.creditsAmount > 0 ? "+" : ""}${tx.creditsAmount ?? ""}`;
          const tdType = scope.document.createElement("td");
          const typeSpan = scope.document.createElement("span");
          typeSpan.className = statusClass;
          typeSpan.textContent = String(tx.type ?? "");
          tdType.appendChild(typeSpan);
          const tdDate = scope.document.createElement("td");
          tdDate.textContent = date;

          tr.append(tdId, tdEmail, tdModel, tdCredits, tdType, tdDate);
          usageBody.appendChild(tr);
        }
      });
      updatePaginationUI("Tx", meta);
    } catch (e) {
      console.error("Error loading transactions:", e);
    }
  }
  function filterUsers() {
    const input = scope.document.getElementById("userSearchInput");
    if (!input || !tbody) return;
    const term = input.value.toLowerCase();
    const rows = tbody.querySelectorAll("tr");
    rows.forEach((row) => {
      const text = row.textContent.toLowerCase();
      row.style.display = text.includes(term) ? "" : "none";
    });
  }
  async function loadAdminTickets() {
    setPaginationLoading("Ticket", true);
    const refreshIcon = scope.document.getElementById("refreshIconTickets");
    if (refreshIcon) refreshIcon.classList.add("spin");
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/are-you-sure-you-want-to-admin/tickets?page=${ticketsPage}&limit=${ticketsLimit}`,
        {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.token}`,
          },
        },
      );
      if (res.ok) {
        const result = await res.json();
        const tickets = result.data || [];
        const meta = result.meta || {
          page: 1,
          lastPage: 1,
          total: tickets.length,
        };
        const tableBody = scope.document.getElementById("ticketsTableBody");
        tableBody.replaceChildren();
        if (tickets.length === 0) {
          const tr = scope.document.createElement("tr");
          const td = scope.document.createElement("td");
          td.colSpan = 7;
          td.style.textAlign = "center";
          td.style.padding = "20px";
          td.textContent = "No tickets found";
          tr.appendChild(td);
          tableBody.appendChild(tr);
        } else {
          tickets.forEach((t) => {
            const safeStatus = String(t.status || "").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
            const safePriority = String(t.priority || "medium").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
            const creationDate = new Date(t.createdAt).toLocaleDateString(
              "uk-UA",
              {
                year: "numeric",
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              },
            );
            const tr = scope.document.createElement("tr");
            tr.setAttribute("data-ticket-id", String(t.id ?? ""));

            const tdId = scope.document.createElement("td");
            tdId.setAttribute("data-label", "Ticket ID");
            tdId.textContent = `Ticket #${t.id ?? ""}`;

            const tdUser = scope.document.createElement("td");
            tdUser.setAttribute("data-label", "User");
            tdUser.textContent = t.user ? String(t.user.name || t.user.email || "Unknown") : "Unknown";

            const tdSubject = scope.document.createElement("td");
            tdSubject.setAttribute("data-label", "Subject");
            tdSubject.style.fontWeight = "600";
            tdSubject.style.color = "white";
            tdSubject.textContent = String(t.subject ?? "");

            const tdPriority = scope.document.createElement("td");
            tdPriority.setAttribute("data-label", "Priority");
            const prioSpan = scope.document.createElement("span");
            prioSpan.className = `status-badge priority-${safePriority}`;
            prioSpan.textContent = String(t.priority || "MEDIUM");
            tdPriority.appendChild(prioSpan);

            const tdStatus = scope.document.createElement("td");
            tdStatus.setAttribute("data-label", "Status");
            const statusSpan = scope.document.createElement("span");
            statusSpan.className = `status-badge status-${safeStatus}`;
            statusSpan.textContent = String(t.status ?? "");
            tdStatus.appendChild(statusSpan);

            const tdCreated = scope.document.createElement("td");
            tdCreated.setAttribute("data-label", "Created");
            tdCreated.textContent = creationDate;

            const tdAction = scope.document.createElement("td");
            tdAction.setAttribute("data-label", "Action");
            tdAction.style.textAlign = "right";
            if (t.status !== "CLOSED") {
              const btn = scope.document.createElement("button");
              btn.className = "action-btn primary-btn";
              btn.setAttribute("aria-label", "Reply On Ticket");
              btn.style.width = "100%";
              btn.textContent = "Reply";
              scope.listen(btn, "click", () => openReplyModal(t.id, t.subject));
              tdAction.appendChild(btn);
            } else {
              const resolved = scope.document.createElement("span");
              resolved.style.color = "#2ecc71";
              resolved.textContent = "Resolved";
              tdAction.appendChild(resolved);
            }

            tr.append(tdId, tdUser, tdSubject, tdPriority, tdStatus, tdCreated, tdAction);
            tableBody.appendChild(tr);
          });
        }
        updatePaginationUI("Ticket", meta);
      }
    } catch (e) {
      console.error(e);
    } finally {
      if (refreshIcon) refreshIcon.classList.remove("spin");
    }
  }
  async function processTx(id, action) {
    const endpoint =
      action === "approve" ? "approve-transaction" : "decline-transaction";
    if (!confirm(`Are you sure you want to ${action.toUpperCase()}?`)) return;
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/are-you-sure-you-want-to-admin/${endpoint}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.token}`,
          },
          body: JSON.stringify({
            txId: id,
          }),
        },
      );
      if (res.ok) {
        loadTransactions();
        loadUsers();
      } else {
        context.showToast("Failed!", "error");
      }
    } catch (e) {
      context.showToast("Server Error...", "error");
    }
  }
  async function addCreditsPrompt(userId) {
    const amount = prompt("How many credits to add?");
    if (amount) {
      await scope.fetch(
        `${context.API_BASE_URL}/are-you-sure-you-want-to-admin/add-credits`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.token}`,
          },
          body: JSON.stringify({
            userId: Number(userId),
            amount: Number(amount),
          }),
        },
      );
      loadUsers();
    }
  }
  let currentTicketId = null;
  function openReplyModal(id, userMessage) {
    currentTicketId = id;
    scope.document.getElementById("modalTicketId").textContent = id;
    scope.document.getElementById("modalUserMessage").textContent = userMessage;
    scope.document.getElementById("replyInput").value = "";
    replyModal.style.display = "flex";
  }
  function closeReplyModal() {
    replyModal.style.display = "none";
  }
  async function submitReply() {
    const replyText = scope.document.getElementById("replyInput").value;
    if (!replyText.trim()) {
      alert("Enter a reply");
      return;
    }
    try {
      const res = await scope.fetch(
        `${context.API_BASE_URL}/support/admin/resolve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${context.token}`,
          },
          body: JSON.stringify({
            ticketId: currentTicketId,
            response: replyText,
          }),
        },
      );
      if (res.ok) {
        closeReplyModal();
        loadAdminTickets();
      } else {
        context.showToast("Failed", "error");
      }
    } catch (e) {
      context.showToast("Server Error", "error");
    }
  }
  scope.window.onclick = function (event) {
    if (event.target == replyModal) {
      closeReplyModal();
    }
  };
  scope.window.addEventListener("DOMContentLoaded", () => {
    context.initAdmin();
  });
  Object.defineProperty(context, "tbody", {
    configurable: true,
    get: () => tbody,
  });
  Object.defineProperty(context, "replyModal", {
    configurable: true,
    get: () => replyModal,
  });
  Object.defineProperty(context, "usersPage", {
    configurable: true,
    get: () => usersPage,
    set: (value) => {
      usersPage = value;
    },
  });
  Object.defineProperty(context, "usersLimit", {
    configurable: true,
    get: () => usersLimit,
  });
  Object.defineProperty(context, "txPage", {
    configurable: true,
    get: () => txPage,
    set: (value) => {
      txPage = value;
    },
  });
  Object.defineProperty(context, "txLimit", {
    configurable: true,
    get: () => txLimit,
  });
  Object.defineProperty(context, "ticketsPage", {
    configurable: true,
    get: () => ticketsPage,
    set: (value) => {
      ticketsPage = value;
    },
  });
  Object.defineProperty(context, "ticketsLimit", {
    configurable: true,
    get: () => ticketsLimit,
  });
  Object.defineProperty(context, "loadAdminProfile", {
    configurable: true,
    get: () => loadAdminProfile,
  });
  Object.defineProperty(context, "setPaginationLoading", {
    configurable: true,
    get: () => setPaginationLoading,
  });
  Object.defineProperty(context, "updatePaginationUI", {
    configurable: true,
    get: () => updatePaginationUI,
  });
  Object.defineProperty(context, "loadUsers", {
    configurable: true,
    get: () => loadUsers,
  });
  Object.defineProperty(context, "loadTransactions", {
    configurable: true,
    get: () => loadTransactions,
  });
  Object.defineProperty(context, "filterUsers", {
    configurable: true,
    get: () => filterUsers,
  });
  Object.defineProperty(context, "loadAdminTickets", {
    configurable: true,
    get: () => loadAdminTickets,
  });
  Object.defineProperty(context, "processTx", {
    configurable: true,
    get: () => processTx,
  });
  Object.defineProperty(context, "addCreditsPrompt", {
    configurable: true,
    get: () => addCreditsPrompt,
  });
  Object.defineProperty(context, "currentTicketId", {
    configurable: true,
    get: () => currentTicketId,
    set: (value) => {
      currentTicketId = value;
    },
  });
  Object.defineProperty(context, "openReplyModal", {
    configurable: true,
    get: () => openReplyModal,
  });
  Object.defineProperty(context, "closeReplyModal", {
    configurable: true,
    get: () => closeReplyModal,
  });
  Object.defineProperty(context, "submitReply", {
    configurable: true,
    get: () => submitReply,
  });
  scope.expose("loadAdminProfile", loadAdminProfile);
  scope.expose("setPaginationLoading", setPaginationLoading);
  scope.expose("updatePaginationUI", updatePaginationUI);
  scope.expose("loadUsers", loadUsers);
  scope.expose("loadTransactions", loadTransactions);
  scope.expose("filterUsers", filterUsers);
  scope.expose("loadAdminTickets", loadAdminTickets);
  scope.expose("processTx", processTx);
  scope.expose("addCreditsPrompt", addCreditsPrompt);
  scope.expose("openReplyModal", openReplyModal);
  scope.expose("closeReplyModal", closeReplyModal);
  scope.expose("submitReply", submitReply);
}
