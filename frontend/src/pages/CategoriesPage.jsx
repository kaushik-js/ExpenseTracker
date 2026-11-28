import React, { useState, useEffect } from 'react'
import { api } from '../api/client'

export default function CategoriesPage() {
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)

  // Add / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState(null)
  const [formData, setFormData] = useState({ name: '', type: 'EXPENSE', icon: 'tag' })

  const loadCategories = () => {
    setLoading(true)
    api
      .getCategories()
      .then((data) => setCategories(data || []))
      .catch((err) => alert(err.message))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadCategories()
  }, [])

  const openCreateModal = () => {
    setEditingCategory(null)
    setFormData({ name: '', type: 'EXPENSE', icon: 'tag' })
    setIsModalOpen(true)
  }

  const openEditModal = (cat) => {
    setEditingCategory(cat)
    setFormData({ name: cat.name, type: cat.type, icon: cat.icon || 'tag' })
    setIsModalOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      if (editingCategory) {
        await api.updateCategory(editingCategory.id, formData)
      } else {
        await api.createCategory(formData)
      }
      setIsModalOpen(false)
      loadCategories()
    } catch (err) {
      alert(err.message)
    }
  }

  const handleDelete = async (cat) => {
    if (!confirm(`Are you sure you want to delete category "${cat.name}"?`)) return
    try {
      await api.deleteCategory(cat.id)
      loadCategories()
    } catch (err) {
      alert(err.message)
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
        <div>
          <h1>Income &amp; Expense Categories</h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Customize your transaction categories, icons, and flow types.
          </p>
        </div>
        <button className="btn" onClick={openCreateModal}>
          + Add Category
        </button>
      </div>

      {loading ? (
        <p>Loading categories...</p>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Category Name</th>
                <th>Flow Type</th>
                <th>Icon Code</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((cat) => (
                <tr key={cat.id}>
                  <td style={{ fontWeight: 600 }}>{cat.name}</td>
                  <td>
                    <span
                      className={`badge ${
                        cat.type === 'INCOME'
                          ? 'badge-success'
                          : cat.type === 'EXPENSE'
                          ? 'badge-danger'
                          : 'badge-neutral'
                      }`}
                    >
                      {cat.type}
                    </span>
                  </td>
                  <td style={{ color: 'var(--text-muted)' }}>{cat.icon || 'tag'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => openEditModal(cat)}>
                        Edit
                      </button>
                      <button className="btn btn-danger btn-sm" onClick={() => handleDelete(cat)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-box">
            <div className="modal-header">
              <h2 className="modal-title">
                {editingCategory ? `Edit Category: ${editingCategory.name}` : 'New Category'}
              </h2>
              <button className="close-btn" onClick={() => setIsModalOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleSubmit}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Category Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Groceries, Dividends, Travel"
                  className="input"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>

              <div style={{ marginBottom: '0.75rem' }}>
                <label className="card-title">Flow Type</label>
                <select
                  className="select"
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                >
                  <option value="EXPENSE">EXPENSE</option>
                  <option value="INCOME">INCOME</option>
                  <option value="BOTH">BOTH (Income &amp; Expense)</option>
                </select>
              </div>

              <div style={{ marginBottom: '1.25rem' }}>
                <label className="card-title">Icon Identifier (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g., shopping-cart, coffee, briefcase"
                  className="input"
                  value={formData.icon}
                  onChange={(e) => setFormData({ ...formData, icon: e.target.value })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setIsModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  {editingCategory ? 'Save Changes' : 'Create Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
