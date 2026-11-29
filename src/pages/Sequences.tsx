import React, { useState, useEffect } from 'react';
import { Plus, ArrowLeft, AlertCircle } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import CreateSequence from '../components/sequences/CreateSequence';
import EditSequence from '../components/sequences/EditSequence';
import SequenceList from '../components/sequences/SequenceList';
import { Sequence } from '../components/sequences/types';
import { crmApi } from '../lib/crmApi';

const Sequences = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const selectedLeads: string[] = location.state?.selectedLeads || [];
  const leadSource: 'email' | 'calling' = location.state?.leadSource || 'email';

  const [sequences, setSequences] = useState<Sequence[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedSequence, setSelectedSequence] = useState<string | null>(null);
  const [isAddingLeads, setIsAddingLeads] = useState(false);
  const [expandedSequence, setExpandedSequence] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState<Sequence | null>(null);

  useEffect(() => {
    if (selectedLeads.length > 0) {
      setIsAddingLeads(true);
    }
  }, [selectedLeads.length]);

  useEffect(() => {
    fetchSequences();
  }, []);

  const fetchSequences = async () => {
    try {
      const data = await crmApi.getSequences();
      setSequences(data);
      setError(null);
    } catch (err: any) {
      console.error('Error fetching sequences:', err);
      setError(err.message || 'Failed to load sequences.');
    }
  };

  const createSequence = async (newSequence: Omit<Sequence, 'id' | 'enabled' | 'version'>) => {
    try {
      await crmApi.createSequence({
        ...newSequence,
        leadIds: selectedLeads,
        leadSource,
      });
      toast.success('Sequence created');
      if (selectedLeads.length > 0) {
        setIsAddingLeads(false);
        navigate('/email-leads');
      } else {
        setIsCreating(false);
        fetchSequences();
      }
      setError(null);
    } catch (err: any) {
      console.error('Error in sequence creation:', err);
      setError(err.message || 'Failed to create sequence.');
    }
  };

  const updateSequence = async (updatedSequence: {
    id: string;
    name: string;
    description: string;
    steps: Sequence['steps'];
    version: number;
  }) => {
    try {
      await crmApi.updateSequence(updatedSequence.id, updatedSequence);
      toast.success('Sequence updated');
      setIsEditing(null);
      fetchSequences();
    } catch (err: any) {
      console.error('Error updating sequence:', err);
      setError(err.message || 'Failed to update sequence.');
    }
  };

  const addLeadsToSequence = async () => {
    if (!selectedSequence) {
      setError('Please select a sequence');
      return;
    }

    try {
      await crmApi.addLeadsToSequence(selectedSequence, selectedLeads, leadSource);
      toast.success(`Added ${selectedLeads.length} leads to sequence`);
      setIsAddingLeads(false);
      navigate('/email-leads');
    } catch (err: any) {
      console.error('Error adding leads to sequence:', err);
      setError(err.message || 'Failed to add leads to sequence.');
    }
  };

  const removeLead = async (sequenceId: string, leadId: string) => {
    try {
      await crmApi.removeLeadFromSequence(sequenceId, leadId);
      fetchSequences();
    } catch (err: any) {
      console.error('Error removing lead:', err);
      setError(err.message || 'Failed to remove lead.');
    }
  };

  const toggleSequenceEnabled = async (sequenceId: string, enabled: boolean) => {
    try {
      await crmApi.toggleSequence(sequenceId, enabled);
      fetchSequences();
    } catch (err: any) {
      console.error('Error toggling sequence:', err);
      setError(err.message || 'Failed to update sequence.');
    }
  };

  if (isAddingLeads) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate('/email-leads')}
            className="text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <h1 className="text-2xl font-bold">Add {selectedLeads.length} Leads to Sequence</h1>
        </div>

        {error && (
          <div className="flex items-center gap-2 p-4 bg-red-50 text-red-700 rounded-lg">
            <AlertCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-white p-6 rounded-lg shadow space-y-6">
          <div>
            <h2 className="text-lg font-semibold mb-4">Select Existing Sequence</h2>
            <div className="grid gap-4">
              {sequences.map((sequence) => (
                <label
                  key={sequence.id}
                  className={`flex items-center justify-between p-4 border rounded-lg cursor-pointer ${
                    selectedSequence === sequence.id
                      ? 'border-blue-500 bg-blue-50'
                      : 'hover:bg-gray-50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="radio"
                      name="sequence"
                      value={sequence.id}
                      checked={selectedSequence === sequence.id}
                      onChange={(e) => setSelectedSequence(e.target.value)}
                      className="text-blue-600 focus:ring-blue-500"
                    />
                    <div>
                      <div className="font-medium">{sequence.name}</div>
                      <div className="text-sm text-gray-500">{sequence.description}</div>
                    </div>
                  </div>
                  <div className="text-sm text-gray-500">
                    {sequence.steps.length} steps
                  </div>
                </label>
              ))}
              {sequences.length === 0 && (
                <p className="text-sm text-gray-500">No sequences yet. Create one below.</p>
              )}
            </div>

            {sequences.length > 0 && (
              <div className="mt-4 flex justify-end">
                <button
                  onClick={addLeadsToSequence}
                  disabled={!selectedSequence}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  Add to Selected Sequence
                </button>
              </div>
            )}
          </div>

          <div className="border-t pt-6">
            <button
              onClick={() => {
                setIsCreating(true);
                setIsAddingLeads(false);
              }}
              className="flex items-center gap-2 text-blue-600 hover:text-blue-700"
            >
              <Plus className="h-5 w-5" />
              <span>Or Create a New Sequence</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center gap-2 p-4 bg-red-50 text-red-700 rounded-lg">
          <AlertCircle className="h-5 w-5" />
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            className="ml-auto text-sm hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Sequences</h1>
        <button
          onClick={() => setIsCreating(true)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
        >
          <Plus className="h-5 w-5" />
          <span>Create Sequence</span>
        </button>
      </div>

      {isCreating ? (
        <CreateSequence
          onCancel={() => setIsCreating(false)}
          onSubmit={createSequence}
        />
      ) : isEditing ? (
        <EditSequence
          sequence={isEditing}
          onCancel={() => setIsEditing(null)}
          onSubmit={updateSequence}
        />
      ) : (
        <SequenceList
          sequences={sequences}
          expandedSequence={expandedSequence}
          onToggleExpand={(id) => setExpandedSequence(expandedSequence === id ? null : id)}
          onRemoveLead={removeLead}
          onToggleEnabled={toggleSequenceEnabled}
          onEdit={setIsEditing}
        />
      )}
    </div>
  );
};

export default Sequences;
